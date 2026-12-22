package taopo

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// These tests need PostgreSQL: docker compose up -d db
// Each one gets a database of its own.
func database(t *testing.T) string {
	t.Helper()
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		base = "postgres://taopo:taopo@localhost:5433/taopo"
	}
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, base)
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal(err)
		}
		t.Skip("no PostgreSQL:", err)
	}
	name := fmt.Sprintf("test_%d", rand.Uint64())
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		conn.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)")
		conn.Close(ctx)
	})
	return base[:strings.LastIndex(base, "/")+1] + name
}

type server struct {
	*App
	t    *testing.T
	url  string
	stop func()
}

func start(t *testing.T, dsn string, set ...func(*Config)) *server {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	cfg := Config{DatabaseURL: dsn, AllowLocal: true, WebDir: t.TempDir(), Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	for _, f := range set {
		f(&cfg)
	}
	app, err := New(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	wide := func() *limiter { return newLimiter(1e6, time.Millisecond) }
	app.perVisitor, app.newGates, app.checks, app.sends, app.streams = wide(), wide(), wide(), wide(), wide()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	app.cfg.PublicURL = "http://" + ln.Addr().String()
	done := make(chan error, 1)
	go func() { done <- app.Run(ctx, ln) }()
	var once sync.Once
	s := &server{App: app, t: t, url: app.cfg.PublicURL}
	s.stop = func() {
		once.Do(func() {
			cancel()
			if err := <-done; err != nil {
				t.Error("shutdown:", err)
			}
		})
	}
	t.Cleanup(s.stop)
	return s
}

func (s *server) call(method, path, token string, in, out any) int {
	s.t.Helper()
	body, _ := json.Marshal(in)
	req, _ := http.NewRequest(method, s.url+path, bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		s.t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil {
		if err := json.NewDecoder(res.Body).Decode(out); err != nil {
			s.t.Fatal(method, path, res.StatusCode, err)
		}
	}
	return res.StatusCode
}

type made struct{ ID, Token, Secret, SendURL string }

func (s *server) gate(url string) made {
	var g made
	in := map[string]string{}
	if url != "" {
		in["url"] = url
	}
	if code := s.call("POST", "/api/gates", "", in, &g); code != 201 {
		s.t.Fatal("gate:", code)
	}
	if url != "" {
		if err := s.store.markVerified(context.Background(), g.ID); err != nil {
			s.t.Fatal(err)
		}
	}
	return g
}

func (s *server) send(g made, body, idem string) (string, int) {
	s.t.Helper()
	req, _ := http.NewRequest("POST", s.url+g.SendURL[len(s.url):], strings.NewReader(body))
	if idem != "" {
		req.Header.Set("Idempotency-Key", idem)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		s.t.Fatal(err)
	}
	defer res.Body.Close()
	var out struct{ ID string }
	json.NewDecoder(res.Body).Decode(&out)
	return out.ID, res.StatusCode
}

func (s *server) state(g made) (v stateView) {
	s.t.Helper()
	if code := s.call("GET", "/api/gates/"+g.ID, g.Token, nil, &v); code != 200 {
		s.t.Fatal("state:", code)
	}
	return v
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatal("never happened: " + what)
}

type shopRecord struct {
	Open     bool
	Received []receivedView
}

func TestShopClosedThenOpen(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	g := s.gate("")
	var ids []string
	for i := range 3 {
		id, code := s.send(g, fmt.Sprintf(`{"order":%d}`, i), "")
		if code != 202 {
			t.Fatal(code)
		}
		ids = append(ids, id)
	}
	eventually(t, "first try fails", func() bool { return len(s.state(g).Messages[0].Tries) == 1 })
	v := s.state(g)
	first := v.Messages[0]
	if first.Tries[0].Status != 503 || first.Tries[0].Note != "Closed" || first.NextTryAt == nil {
		t.Errorf("first: %+v", first)
	}
	if len(v.Messages[1].Tries) != 0 || v.Messages[1].NextTryAt != nil || v.Counts.Waiting != 3 {
		t.Errorf("the second should wait behind the first: %+v", v)
	}
	s.call("PUT", "/api/gates/"+g.ID+"/shop", g.Token, map[string]bool{"open": true}, nil)
	eventually(t, "all delivered", func() bool { return s.state(g).Counts.Delivered == 3 })
	var rec shopRecord
	s.call("GET", "/api/gates/"+g.ID+"/shop", g.Token, nil, &rec)
	for i, r := range rec.Received {
		if r.MessageID != ids[i] || r.Copies != 1 {
			t.Errorf("%d: %+v, want %s", i, r, ids[i])
		}
	}
	var req requestView
	if code := s.call("GET", "/api/gates/"+g.ID+"/messages/"+ids[0]+"/request", g.Token, nil, &req); code != 200 {
		t.Fatal(code)
	}
	h := http.Header{}
	for k, val := range req.Headers {
		h.Set(k, val)
	}
	if err := verify(g.Secret, h, []byte(req.Body), time.Now()); err != nil || req.N != 2 {
		t.Error(req, err)
	}
}

// Many senders and two servers on one database: every message arrives, in line order.
func TestOrderHoldsWithTwoServers(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var got []string
	var busy, overlaps atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if busy.Add(1) > 1 {
			overlaps.Add(1)
		}
		defer busy.Add(-1)
		time.Sleep(time.Millisecond)
		mu.Lock()
		got = append(got, r.Header.Get("webhook-id"))
		mu.Unlock()
	}))
	defer target.Close()
	dsn := database(t)
	a, b := start(t, dsn), start(t, dsn)
	g := a.gate(target.URL)
	const n = 200
	var wg sync.WaitGroup
	for w := range 8 {
		wg.Go(func() {
			for i := range n / 8 {
				s := a
				if (w+i)%2 == 0 {
					s = b
				}
				if _, code := s.send(g, `{}`, ""); code != 202 {
					t.Error(code)
				}
			}
		})
	}
	wg.Wait()
	eventually(t, "all delivered", func() bool { return a.state(g).Counts.Delivered == n })
	rows, _ := a.store.db.Query(context.Background(), `SELECT id FROM messages WHERE gate_id = $1 ORDER BY seq`, g.ID)
	want, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if strings.Join(got, " ") != strings.Join(want, " ") {
		t.Errorf("order differs: %d arrived of %d", len(got), n)
	}
	if overlaps.Load() > 0 {
		t.Error("two messages of one gate were in flight together")
	}
}

// One app being slow or down must not hold up another.
func TestGatesDoNotBlockEachOther(t *testing.T) {
	t.Parallel()
	hang := make(chan struct{})
	slow := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-hang }))
	defer slow.Close()
	defer close(hang)
	quick := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	defer quick.Close()
	s := start(t, database(t))
	g1, g2 := s.gate(slow.URL), s.gate(quick.URL)
	s.send(g1, `{}`, "")
	eventually(t, "slow one knocking", func() bool { return s.state(g1).Messages[0].Status == "knocking" })
	s.send(g2, `{}`, "")
	eventually(t, "quick one delivered", func() bool { return s.state(g2).Counts.Delivered == 1 })
}

// A server that dies mid-try leaves a lease behind. When it runs out, the message goes
// again, and an answer from the dead server's try cannot change it.
func TestDeadWorker(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	s := start(t, database(t))
	g := s.gate("")
	s.stop()
	dsn := s.cfg.DatabaseURL
	st, err := New(ctx, Config{DatabaseURL: dsn, Log: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	defer st.store.db.Close()
	id, err := st.store.accept(ctx, g.ID, []byte(`{}`), nil, 10)
	if err != nil {
		t.Fatal(err)
	}
	dead, err := st.store.claim(ctx, 5, 300*time.Millisecond)
	if err != nil || len(dead) != 1 || dead[0].MsgID != id {
		t.Fatal(dead, err)
	}
	if again, _ := st.store.claim(ctx, 5, time.Second); len(again) != 0 {
		t.Fatal("taken twice while the lease holds")
	}
	time.Sleep(350 * time.Millisecond)
	next, err := st.store.claim(ctx, 5, time.Minute)
	if err != nil || len(next) != 1 || next[0].N != 2 {
		t.Fatal(next, err)
	}
	if err := st.store.finish(ctx, dead[0], outcome{Status: 200}); err != nil {
		t.Fatal(err)
	}
	v, _ := st.store.state(ctx, g.ID)
	if v.Messages[0].Status != "knocking" {
		t.Error("a late answer changed the message:", v.Messages[0].Status)
	}
	if err := st.store.finish(ctx, next[0], outcome{Status: 503, Wait: time.Second}); err != nil {
		t.Fatal(err)
	}
	if v, _ = st.store.state(ctx, g.ID); v.Messages[0].Status != "waiting" || len(v.Messages[0].Tries) != 2 {
		t.Errorf("%+v", v.Messages[0])
	}
}

func TestShopIgnoresRepeats(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	g := s.gate("")
	s.call("PUT", "/api/gates/"+g.ID+"/shop", g.Token, map[string]bool{"open": true}, nil)
	for range 2 {
		if code, _, err := post(t.Context(), http.DefaultClient, s.courier.shopBase+"/shop/"+g.ID, g.Secret, "msg_same", time.Now(), []byte(`{"order":1}`)); err != nil || code != 204 {
			t.Fatal(code, err)
		}
	}
	if code, _, _ := post(t.Context(), http.DefaultClient, s.courier.shopBase+"/shop/"+g.ID, newSecret(), "msg_forged", time.Now(), []byte(`{}`)); code != 401 {
		t.Error("forged message got", code)
	}
	var rec shopRecord
	s.call("GET", "/api/gates/"+g.ID+"/shop", g.Token, nil, &rec)
	if len(rec.Received) != 1 || rec.Received[0].Copies != 2 {
		t.Errorf("%+v", rec)
	}
}

// The shop takes the order but its answer is lost. Tao Po cannot know, so it sends again.
func TestLostAnswerMeansOneRepeat(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	g := s.gate("")
	s.call("PUT", "/api/gates/"+g.ID+"/shop", g.Token, map[string]bool{"open": true, "loseNextAnswer": true}, nil)
	s.send(g, `{"order":1}`, "")
	eventually(t, "delivered", func() bool { return s.state(g).Counts.Delivered == 1 })
	tries := s.state(g).Messages[0].Tries
	if len(tries) != 2 || tries[0].Status != 0 || tries[0].Note != "Line dropped before an answer" {
		t.Errorf("%+v", tries)
	}
	var rec shopRecord
	s.call("GET", "/api/gates/"+g.ID+"/shop", g.Token, nil, &rec)
	if len(rec.Received) != 1 || rec.Received[0].Copies != 2 {
		t.Errorf("%+v", rec)
	}
}

func TestPageIsCompressed(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	page := strings.Repeat("Tao po! ", 1000)
	if err := os.WriteFile(s.cfg.WebDir+"/index.html", []byte(page), 0o600); err != nil {
		t.Fatal(err)
	}
	res, err := http.Get(s.url) // Go asks for gzip and unpacks it by itself
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	got, _ := io.ReadAll(res.Body)
	if string(got) != page || !res.Uncompressed || res.Header.Get("Content-Type") != "text/html; charset=utf-8" {
		t.Error(res.Header, len(got))
	}
	if res, _ := http.Get(s.url + "/nope.js"); res.StatusCode != 404 {
		t.Error(res.StatusCode)
	}
}

func TestPageOnAnotherHost(t *testing.T) {
	t.Parallel()
	const site = "https://page.example"
	s := start(t, database(t), func(c *Config) { c.PageURL = site + "/tao-po/" })
	if err := os.WriteFile(s.cfg.WebDir+"/og.jpg", []byte("picture"), 0o600); err != nil {
		t.Fatal(err)
	}
	g := s.gate("")
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	do := func(method, path, from string, ask bool) *http.Response {
		req, _ := http.NewRequest(method, s.url+path, nil)
		if from != "" {
			req.Header.Set("Origin", from)
		}
		if ask {
			req.Header.Set("Access-Control-Request-Method", "PUT")
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	stream := "/api/gates/" + g.ID + "/events?token=" + g.Token
	allowed := func(r *http.Response) string { return r.Header.Get("Access-Control-Allow-Origin") }

	for path, code := range map[string]int{"/api/health": 200, stream: 200, "/api/nope": 404, "/api/gates/" + g.ID: 404} {
		if r := do("GET", path, site, false); r.StatusCode != code || allowed(r) != site || r.Header.Get("Vary") != "Origin" {
			t.Error(path, r.StatusCode, r.Header)
		}
		for _, other := range []string{"", "null", "http://page.example", "https://page.example.evil.test", "https://evil.test"} {
			if r := do("GET", path, other, false); allowed(r) != "" {
				t.Errorf("%s is open to %q", path, other)
			}
		}
	}
	if r := do("OPTIONS", "/api/gates/"+g.ID+"/shop", site, true); r.StatusCode != 204 || allowed(r) != site || r.Header.Get("Access-Control-Allow-Headers") != "Authorization, Content-Type" {
		t.Error("asking first:", r.StatusCode, r.Header)
	}
	if r := do("OPTIONS", "/api/gates/"+g.ID+"/shop", "https://evil.test", true); allowed(r) != "" || r.Header.Get("Access-Control-Allow-Methods") != "" {
		t.Error("another site asking first:", r.StatusCode, r.Header)
	}
	if r := do("POST", strings.TrimPrefix(g.SendURL, s.url), site, false); r.StatusCode == 301 || allowed(r) != "" {
		t.Error("send address:", r.StatusCode, r.Header)
	}

	if r := do("GET", "/", "", false); r.StatusCode != 301 || r.Header.Get("Location") != site+"/tao-po/" {
		t.Error("front door:", r.StatusCode, r.Header)
	}
	for path, code := range map[string]int{"/og.jpg": 200, "/nope": 404, "/api/": 404} {
		if r := do("GET", path, "", false); r.StatusCode != code {
			t.Error(path, r.StatusCode)
		}
	}

	s.perVisitor = newLimiter(1, time.Hour)
	do("GET", "/api/health", site, false)
	if r := do("GET", "/api/health", site, false); r.StatusCode != 429 || allowed(r) != site || r.Header.Get("Access-Control-Expose-Headers") != "Retry-After" {
		t.Error("too many:", r.StatusCode, r.Header)
	}
}

func TestGivesUpAndMovesOn(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	s := start(t, database(t))
	g := s.gate("")
	bad, _ := s.send(g, `{"n":1}`, "")
	s.send(g, `{"n":2}`, "")
	eventually(t, "a try", func() bool { return len(s.state(g).Messages[0].Tries) == 1 })
	s.store.db.Exec(ctx, `UPDATE messages SET spent = $2, next_try_at = now() WHERE id = $1`, bad, shopTries-1)
	s.courier.poke()
	eventually(t, "gives up, next one knocks", func() bool {
		m := s.state(g).Messages
		return m[0].Status == "gave_up" && len(m[1].Tries) > 0
	})
	if code := s.call("POST", "/api/gates/"+g.ID+"/messages/"+bad+"/retry", g.Token, nil, nil); code != 200 {
		t.Fatal(code)
	}
	s.call("PUT", "/api/gates/"+g.ID+"/shop", g.Token, map[string]bool{"open": true}, nil)
	eventually(t, "both delivered", func() bool { return s.state(g).Counts.Delivered == 2 })
	if code := s.call("POST", "/api/gates/"+g.ID+"/messages/"+bad+"/retry", g.Token, nil, nil); code != 404 {
		t.Error("a delivered message was put back in line:", code)
	}
}

func TestIngest(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	g := s.gate("")
	one, _ := s.send(g, `{"a":1}`, "key")
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			if id, code := s.send(g, `{"a":1}`, "key"); id != one || code != 202 {
				t.Error("repeat got", id, code)
			}
		})
	}
	wg.Wait()
	if n := len(s.state(g).Messages); n != 1 {
		t.Error("queued", n)
	}
	if _, code := s.send(g, `not json`, ""); code != 400 {
		t.Error(code)
	}
	if _, code := s.send(g, `"`+strings.Repeat("x", maxBody)+`"`, ""); code != 413 {
		t.Error(code)
	}
	if _, code := s.send(g, `"`+strings.Repeat("ñ", 3000)+`"`, ""); code != 202 {
		t.Error(code)
	}
	if m := s.state(g).Messages; !m[len(m)-1].BodyCut || !json.Valid(m[len(m)-1].Body) {
		t.Error("long body should be cut to a valid string")
	}
	for range shopRoom {
		s.send(g, `1`, "")
	}
	if _, code := s.send(g, `1`, ""); code != 429 {
		t.Error("a full line got", code)
	}
}

func TestOwnApp(t *testing.T) {
	t.Parallel()
	var honest atomic.Bool
	app := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if honest.Load() {
			io.Copy(w, r.Body)
		}
	}))
	defer app.Close()
	s := start(t, database(t))
	var g made
	s.call("POST", "/api/gates", "", map[string]string{"url": app.URL}, &g)
	if _, code := s.send(g, `{}`, ""); code != 403 {
		t.Error("unverified gate accepted a message:", code)
	}
	if code := s.call("POST", "/api/gates/"+g.ID+"/verify", g.Token, nil, nil); code != 422 {
		t.Error(code)
	}
	honest.Store(true)
	if code := s.call("POST", "/api/gates/"+g.ID+"/verify", g.Token, nil, nil); code != 200 {
		t.Error(code)
	}
	s.send(g, `{}`, "")
	eventually(t, "delivered", func() bool { return s.state(g).Counts.Delivered == 1 })
}

func TestOnlyTheOwnerSeesAGate(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	g, other := s.gate(""), s.gate("")
	for _, token := range []string{"", "wrong", other.Token} {
		if code := s.call("GET", "/api/gates/"+g.ID, token, nil, nil); code != 404 {
			t.Error(token, code)
		}
	}
	if code := s.call("DELETE", "/api/gates/"+g.ID, g.Token, nil, nil); code != 204 {
		t.Error(code)
	}
	if code := s.call("GET", "/api/gates/"+g.ID, g.Token, nil, nil); code != 404 {
		t.Error(code)
	}
}

func TestEvents(t *testing.T) {
	t.Parallel()
	s := start(t, database(t))
	g := s.gate("")
	res, err := http.Get(s.url + "/api/gates/" + g.ID + "/events?token=" + g.Token)
	if err != nil || res.StatusCode != 200 {
		t.Fatal(res, err)
	}
	defer res.Body.Close()
	seen := make(chan stateView, 50)
	go func() {
		defer close(seen)
		sc := bufio.NewScanner(res.Body)
		sc.Buffer(nil, 1<<20)
		for sc.Scan() {
			if data, ok := strings.CutPrefix(sc.Text(), "data: "); ok {
				var v stateView
				json.Unmarshal([]byte(data), &v)
				seen <- v
			}
		}
	}()
	if v := <-seen; len(v.Messages) != 0 {
		t.Error("first event:", v)
	}
	s.send(g, `{}`, "")
	late := time.After(5 * time.Second)
	for tried := false; !tried; {
		select {
		case v := <-seen:
			tried = len(v.Messages) == 1 && len(v.Messages[0].Tries) == 1
		case <-late:
			t.Fatal("the try never showed up")
		}
	}
	begin := time.Now()
	s.stop() // an open page must not hold up a shutdown
	if d := time.Since(begin); d > 3*time.Second {
		t.Error("shutdown took", d)
	}
}
