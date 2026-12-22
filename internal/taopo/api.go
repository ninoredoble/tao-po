// Package taopo holds messages for apps that are down and keeps knocking until they answer.
package taopo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"math/rand/v2"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	maxBody  = 64 << 10
	shopRoom = 30
	appRoom  = 1000
)

type Config struct {
	DatabaseURL string
	PublicURL   string // how others reach this server, used in send addresses
	WebDir      string
	AllowLocal  bool // for development: lets gates point at http and private addresses
	BehindProxy bool
	// VisitorHeader is a header the host itself sets to the visitor's address. Empty: not used.
	VisitorHeader string
	// PageURL is set when the page lives on another host. That site alone may use the API from a browser.
	PageURL string
	Log     *slog.Logger
}

type App struct {
	cfg     Config
	log     *slog.Logger
	store   *store
	shop    *shop
	hub     *hub
	courier *courier

	perVisitor, newGates, checks, sends, streams *limiter
	stopping                                     chan struct{}
}

func New(ctx context.Context, cfg Config) (*App, error) {
	db, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	a := &App{
		cfg: cfg, log: cfg.Log, store: &store{db}, shop: &shop{db}, hub: newHub(),
		perVisitor: newLimiter(120, 250*time.Millisecond),
		newGates:   newLimiter(10, 2*time.Minute),
		checks:     newLimiter(5, 20*time.Second),
		sends:      newLimiter(30, time.Second),
		streams:    newLimiter(20, 3*time.Second),
		stopping:   make(chan struct{}),
	}
	if cfg.AllowLocal { // development reloads the page far more often than a visitor does
		a.newGates = newLimiter(500, time.Second)
	}
	if err := a.store.migrate(ctx); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	a.courier = &courier{store: a.store, public: newClient(cfg.AllowLocal), local: newClient(true),
		wake: make(chan struct{}, 1), log: cfg.Log}
	return a, nil
}

// Run serves until ctx ends, then stops taking work and lets what is under way finish.
func (a *App) Run(ctx context.Context, ln net.Listener) error {
	defer a.store.db.Close()

	// The practice shop gets its own door, reachable from this machine only.
	shopLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	a.courier.shopBase = "http://" + shopLn.Addr().String()
	mux := http.NewServeMux()
	mux.Handle("POST /shop/{id}", a.shop)
	shopSrv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go shopSrv.Serve(shopLn)
	defer shopSrv.Close()

	background, cancel := context.WithCancel(ctx)
	defer cancel()
	go a.listen(background)
	go a.tidy(background)
	delivered := make(chan struct{})
	go func() { defer close(delivered); a.courier.run(background) }()

	srv := &http.Server{Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: 2 * time.Minute}
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(ln) }()
	select {
	case err := <-failed:
		cancel()
		<-delivered
		return err
	case <-ctx.Done():
	}
	close(a.stopping) // ends the event streams, which would otherwise hold the server open
	late, done := context.WithTimeout(context.WithoutCancel(ctx), answerTime+3*time.Second)
	defer done()
	err = srv.Shutdown(late)
	<-delivered
	return err
}

func (a *App) tidy(ctx context.Context) {
	for ctx.Err() == nil {
		if err := a.store.sweep(ctx); err != nil && ctx.Err() == nil {
			a.log.Error("sweep", "err", err)
		}
		for _, l := range []*limiter{a.perVisitor, a.newGates, a.checks, a.sends, a.streams} {
			l.forget()
		}
		sleep(ctx, 10*time.Minute)
	}
}

// ---- routes

type problem struct {
	code int
	text string
	wait time.Duration
}

func (p problem) Error() string { return p.text }

type handler func(w http.ResponseWriter, r *http.Request) error

func (a *App) routes() http.Handler {
	pageOrigin := origin(a.cfg.PageURL)
	mux := http.NewServeMux()
	on := func(pattern string, h handler) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) { a.answer(w, r, h) })
	}
	on("GET /api/health", a.health)
	on("POST /api/gates", a.createGate)
	on("GET /api/gates/{id}", a.owner(a.getState))
	on("DELETE /api/gates/{id}", a.owner(a.deleteGate))
	on("GET /api/gates/{id}/events", a.owner(a.events))
	on("POST /api/gates/{id}/verify", a.owner(a.verifyGate))
	on("GET /api/gates/{id}/shop", a.owner(a.getShop))
	on("PUT /api/gates/{id}/shop", a.owner(a.putShop))
	on("POST /api/gates/{id}/orders", a.owner(a.order))
	on("GET /api/gates/{id}/messages/{msg}/request", a.owner(a.request))
	on("POST /api/gates/{id}/messages/{msg}/retry", a.owner(a.retry))
	on("POST /in/{key}", a.ingest)
	on("/api/", func(http.ResponseWriter, *http.Request) error { return errNotFound })
	mux.Handle("/", a.web())
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		if strings.HasPrefix(r.URL.Path, "/api/") && pageOrigin != "" && welcome(w, r, pageOrigin) {
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func origin(page string) string {
	u, err := url.Parse(page)
	if err != nil || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}

// welcome lets the page read the API from its own host, and no other site. It reports whether
// the request was only the browser asking first, which is answered here and touches nothing else.
func welcome(w http.ResponseWriter, r *http.Request, page string) bool {
	h := w.Header()
	h.Add("Vary", "Origin")
	if r.Header.Get("Origin") != page {
		return false
	}
	h.Set("Access-Control-Allow-Origin", page)
	h.Set("Access-Control-Expose-Headers", "Retry-After")
	if r.Method != http.MethodOptions || r.Header.Get("Access-Control-Request-Method") == "" {
		return false
	}
	h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
	h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
	h.Set("Access-Control-Max-Age", "7200")
	w.WriteHeader(http.StatusNoContent)
	return true
}

func (a *App) answer(w http.ResponseWriter, r *http.Request, h handler) {
	err := error(nil)
	if wait := a.perVisitor.take(visitor(r, a.cfg.BehindProxy, a.cfg.VisitorHeader)); wait > 0 {
		err = problem{http.StatusTooManyRequests, "That is a lot of requests. Wait a moment and try again.", wait}
	} else {
		w.Header().Set("Cache-Control", "no-store")
		err = h(w, r)
	}
	if err == nil || r.Context().Err() != nil {
		return
	}
	var p problem
	var big *http.MaxBytesError
	switch {
	case errors.As(err, &p):
	case errors.Is(err, errNotFound):
		p = problem{code: http.StatusNotFound, text: "There is nothing here. It may have expired."}
	case errors.As(err, &big):
		p = problem{code: http.StatusRequestEntityTooLarge, text: "Messages can be up to 64 KB."}
	default:
		a.log.Error("request", "route", r.Pattern, "err", err)
		p = problem{code: http.StatusInternalServerError, text: "Something went wrong on our side. Try again."}
	}
	if p.wait > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(p.wait.Seconds()))))
	}
	reply(w, p.code, map[string]string{"error": p.text})
}

func reply(w http.ResponseWriter, code int, v any) error {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	return json.NewEncoder(w).Encode(v)
}

func read(w http.ResponseWriter, r *http.Request, v any) error {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(v)
	if err != nil && !errors.Is(err, io.EOF) {
		return problem{code: http.StatusBadRequest, text: "That is not the JSON this address expects."}
	}
	return nil
}

func (a *App) owner(h func(http.ResponseWriter, *http.Request, gate) error) handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if token == "" && strings.HasSuffix(r.Pattern, "/events") {
			token = r.URL.Query().Get("token") // EventSource cannot send headers
		}
		g, err := a.store.owned(r.Context(), r.PathValue("id"), token)
		if err != nil {
			return err
		}
		return h(w, r, g)
	}
}

func (a *App) health(w http.ResponseWriter, r *http.Request) error {
	if err := a.store.db.Ping(r.Context()); err != nil {
		return err
	}
	return reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *App) createGate(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		URL *string `json:"url"`
	}
	if err := read(w, r, &in); err != nil {
		return err
	}
	if in.URL != nil {
		u, err := checkURL(strings.TrimSpace(*in.URL), a.cfg.AllowLocal)
		if err != nil {
			return problem{code: http.StatusUnprocessableEntity, text: err.Error()}
		}
		in.URL = &u
	}
	if wait := a.newGates.take(visitor(r, a.cfg.BehindProxy, a.cfg.VisitorHeader)); wait > 0 {
		return problem{http.StatusTooManyRequests, "You have made several gates already. Try again in a few minutes.", wait}
	}
	g, token, err := a.store.createGate(r.Context(), in.URL)
	if err != nil {
		return err
	}
	return reply(w, http.StatusCreated, map[string]any{"id": g.ID, "token": token, "kind": g.Kind, "url": g.URL,
		"verified": g.Verified, "secret": g.Secret, "sendUrl": a.cfg.PublicURL + "/in/" + g.SendKey})
}

func (a *App) view(ctx context.Context, id string) (stateView, error) {
	v, err := a.store.state(ctx, id)
	v.SendURL = a.cfg.PublicURL + v.SendURL
	return v, err
}

func (a *App) getState(w http.ResponseWriter, r *http.Request, g gate) error {
	v, err := a.view(r.Context(), g.ID)
	if err != nil {
		return err
	}
	return reply(w, http.StatusOK, v)
}

func (a *App) deleteGate(w http.ResponseWriter, r *http.Request, g gate) error {
	if err := a.store.deleteGate(r.Context(), g.ID); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *App) events(w http.ResponseWriter, r *http.Request, g gate) error {
	if wait := a.streams.take(visitor(r, a.cfg.BehindProxy, a.cfg.VisitorHeader)); wait > 0 {
		return problem{http.StatusTooManyRequests, "Too many open pages. Wait a moment and try again.", wait}
	}
	changed, leave := a.hub.subscribe(g.ID)
	defer leave()
	out := http.NewResponseController(w)
	out.SetReadDeadline(time.Time{})
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	beat := time.NewTicker(20 * time.Second)
	defer beat.Stop()
	for first := true; ; first = false {
		v, err := a.view(r.Context(), g.ID)
		if err != nil {
			if first {
				return err
			}
			return nil // deleted or broken: closing makes the page ask again and get a clear answer
		}
		data, err := json.Marshal(v)
		if err != nil {
			return err
		}
		out.SetWriteDeadline(time.Now().Add(15 * time.Second))
		if _, err := fmt.Fprintf(w, "data: %s\n\n", data); err != nil || out.Flush() != nil {
			return nil
		}
		for wait := true; wait; {
			select {
			case <-r.Context().Done():
				return nil
			case <-a.stopping:
				return nil
			case <-changed:
				wait = false
			case <-beat.C:
				out.SetWriteDeadline(time.Now().Add(15 * time.Second))
				if _, err := io.WriteString(w, ": still here\n\n"); err != nil || out.Flush() != nil {
					return nil
				}
			}
		}
	}
}

func (a *App) verifyGate(w http.ResponseWriter, r *http.Request, g gate) error {
	if g.Kind == "app" && !g.Verified {
		if wait := a.checks.take(visitor(r, a.cfg.BehindProxy, a.cfg.VisitorHeader)); wait > 0 {
			return problem{http.StatusTooManyRequests, "Give it a few seconds before checking again.", wait}
		}
		challenge := newID("c_")
		body, _ := json.Marshal(map[string]string{"type": "taopo.verify", "challenge": challenge})
		status, answer, err := post(r.Context(), a.courier.public, *g.URL, g.Secret, newID("msg_"), time.Now(), body)
		switch {
		case err != nil:
			return problem{code: http.StatusUnprocessableEntity, text: "Your app did not answer: " + strings.ToLower(explain(err)) + "."}
		case status < 200 || status > 299:
			return problem{code: http.StatusUnprocessableEntity, text: fmt.Sprintf("Your app answered %d. It has to answer 200 with the challenge.", status)}
		case !strings.Contains(string(answer), challenge):
			return problem{code: http.StatusUnprocessableEntity, text: "Your app answered, but the challenge was not in its reply."}
		}
		if err := a.store.markVerified(r.Context(), g.ID); err != nil {
			return err
		}
	}
	return reply(w, http.StatusOK, map[string]bool{"verified": true})
}

func (a *App) getShop(w http.ResponseWriter, r *http.Request, g gate) error {
	if g.Kind != "shop" {
		return errNotFound
	}
	open, got, err := a.shop.record(r.Context(), g.ID)
	if err != nil {
		return err
	}
	return reply(w, http.StatusOK, map[string]any{"open": open, "received": got})
}

func (a *App) putShop(w http.ResponseWriter, r *http.Request, g gate) error {
	if g.Kind != "shop" {
		return errNotFound
	}
	var in struct {
		Open           *bool `json:"open"`
		LoseNextAnswer bool  `json:"loseNextAnswer"`
	}
	if err := read(w, r, &in); err != nil {
		return err
	}
	if in.Open == nil {
		return problem{code: http.StatusBadRequest, text: `Send {"open":true} or {"open":false}.`}
	}
	if err := a.shop.set(r.Context(), g.ID, *in.Open, in.LoseNextAnswer); err != nil {
		return err
	}
	if *in.Open {
		if err := a.store.knockNow(r.Context(), g.ID); err != nil {
			return err
		}
	} else if err := notify(r.Context(), a.store.db, g.ID); err != nil {
		return err
	}
	return a.getState(w, r, g)
}

var samples = []struct {
	Item   string
	Amount int
}{{"Rice, 5 kg", 290}, {"Pan de sal, 20 pieces", 100}, {"Coffee, 3-in-1, 10 sachets", 95}, {"Eggs, one tray", 270},
	{"Dried mangoes", 180}, {"Umbrella", 250}, {"Laundry soap, 6 bars", 156}, {"Calamansi, 1 kg", 120}}

func (a *App) order(w http.ResponseWriter, r *http.Request, g gate) error {
	if g.Kind != "shop" {
		return errNotFound
	}
	s := samples[rand.IntN(len(samples))]
	body, _ := json.Marshal(map[string]any{"type": "order.paid", "order": 1000 + rand.IntN(9000), "item": s.Item, "amount": s.Amount, "sample": true})
	return a.accept(w, r, g, body, nil)
}

func (a *App) ingest(w http.ResponseWriter, r *http.Request) error {
	g, err := a.store.byKey(r.Context(), r.PathValue("key"))
	if err != nil {
		return err
	}
	if !g.Verified {
		return problem{code: http.StatusForbidden, text: "Check your app's address first. Tao Po only sends to apps that said yes."}
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		return err
	}
	if !json.Valid(body) {
		return problem{code: http.StatusBadRequest, text: "The message has to be valid JSON."}
	}
	var idem *string
	if k := r.Header.Get("Idempotency-Key"); k != "" {
		if len(k) > 200 {
			return problem{code: http.StatusBadRequest, text: "Idempotency-Key can be up to 200 characters."}
		}
		idem = &k
	}
	return a.accept(w, r, g, body, idem)
}

func (a *App) accept(w http.ResponseWriter, r *http.Request, g gate, body []byte, idem *string) error {
	if wait := a.sends.take(g.ID); wait > 0 {
		return problem{http.StatusTooManyRequests, "Too many messages at once. Wait a second and send it again.", wait}
	}
	room := appRoom
	if g.Kind == "shop" {
		room = shopRoom
	}
	id, err := a.store.accept(r.Context(), g.ID, body, idem, room)
	if errors.Is(err, errFull) {
		return problem{http.StatusTooManyRequests, fmt.Sprintf("%d messages are already waiting at this gate. Let some in first.", room), 30 * time.Second}
	} else if err != nil {
		return err
	}
	return reply(w, http.StatusAccepted, map[string]string{"id": id})
}

func (a *App) request(w http.ResponseWriter, r *http.Request, g gate) error {
	v, err := a.store.lastRequest(r.Context(), g, r.PathValue("msg"))
	if err != nil {
		return err
	}
	v.URL = "http://shop/" + g.ID
	if g.URL != nil {
		v.URL = *g.URL
	}
	return reply(w, http.StatusOK, v)
}

func (a *App) retry(w http.ResponseWriter, r *http.Request, g gate) error {
	if err := a.store.requeue(r.Context(), g.ID, r.PathValue("msg")); err != nil {
		return err
	}
	return reply(w, http.StatusOK, map[string]string{"id": r.PathValue("msg")})
}

// web serves the built page, or sends visitors to PageURL when the page lives there. Files under /assets/ have their content's hash in the name.
func (a *App) web() http.Handler {
	root := os.DirFS(a.cfg.WebDir)
	files := squeeze(http.FileServerFS(root))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.cfg.PageURL != "" && r.URL.Path == "/" {
			w.Header().Set("Cache-Control", "public, max-age=3600")
			http.Redirect(w, r, a.cfg.PageURL, http.StatusMovedPermanently)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if f, err := root.Open(strings.TrimPrefix(path.Clean(r.URL.Path), "/")); err == nil {
			f.Close()
		} else if r.URL.Path != "/" {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "There is no page here.", http.StatusNotFound)
			return
		}
		files.ServeHTTP(w, r)
	})
}
