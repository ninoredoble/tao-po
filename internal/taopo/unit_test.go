package taopo

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
	"time"
)

func TestSignMatchesStandardWebhooks(t *testing.T) {
	// The example published in the Standard Webhooks libraries.
	got, err := sign("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "msg_p5jXN8AQM9LWM0D4loKWxJek", time.Unix(1614265330, 0), []byte(`{"test": 2432232314}`))
	if want := "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="; err != nil || got != want {
		t.Fatalf("got %q %v, want %q", got, err, want)
	}
}

func TestVerify(t *testing.T) {
	secret, now, body := newSecret(), time.Now(), []byte(`{"a":1}`)
	fresh := func(at time.Time) http.Header {
		m, _ := signedHeaders(secret, "msg_1", at, body)
		h := http.Header{}
		for k, v := range m {
			h.Set(k, v)
		}
		return h
	}
	if err := verify(secret, fresh(now), body, now); err != nil {
		t.Error(err)
	}
	two := fresh(now)
	two.Set("webhook-signature", "v1,AAAA "+two.Get("webhook-signature"))
	if err := verify(secret, two, body, now); err != nil {
		t.Error("second of two signatures:", err)
	}
	if verify(secret, fresh(now), []byte(`{"a":2}`), now) == nil {
		t.Error("changed body passed")
	}
	if verify(newSecret(), fresh(now), body, now) == nil {
		t.Error("wrong secret passed")
	}
	if verify(secret, fresh(now.Add(-6*time.Minute)), body, now) == nil {
		t.Error("old message passed")
	}
	if verify(secret, http.Header{}, body, now) == nil {
		t.Error("unsigned message passed")
	}
}

func TestPrivateAddressesAreRefused(t *testing.T) {
	for ip, want := range map[string]bool{
		"8.8.8.8": true, "2606:4700::1111": true,
		"127.0.0.1": false, "10.1.2.3": false, "192.168.1.1": false, "172.16.0.1": false, "169.254.169.254": false,
		"100.64.0.1": false, "0.0.0.0": false, "255.255.255.255": false, "224.0.0.1": false,
		"::1": false, "fe80::1": false, "fd00::1": false, "::ffff:127.0.0.1": false, "64:ff9b::7f00:1": false, "2002:7f00:1::": false,
	} {
		if got := publicIP(netip.MustParseAddr(ip)); got != want {
			t.Errorf("%s: got %v", ip, got)
		}
	}
	srv := httptest.NewServer(http.NotFoundHandler())
	defer srv.Close()
	// "localhost" only shows its true address once it is looked up.
	for _, url := range []string{srv.URL, "http://localhost:" + srv.URL[len("http://127.0.0.1:"):]} {
		_, _, err := post(t.Context(), newClient(false), url, newSecret(), "m", time.Now(), nil)
		if err == nil || explain(err) != "Address is not public" {
			t.Errorf("%s: got %v", url, err)
		}
	}
}

func TestCheckURL(t *testing.T) {
	for raw, ok := range map[string]bool{
		"https://example.com/hook": true, "http://example.com": false, "https://127.0.0.1/": false, "https://[::1]/": false,
		"https://a:b@example.com": false, "https://example.com:8443": false, "ftp://example.com": false, "example.com": false, "": false,
	} {
		if _, err := checkURL(raw, false); (err == nil) != ok {
			t.Errorf("%q: %v", raw, err)
		}
	}
}

func TestPlan(t *testing.T) {
	if w, _ := plan("shop", 1); w != 3*time.Second {
		t.Error(w)
	}
	if w, up := plan("shop", 11); w != 30*time.Second || up {
		t.Error(w, up)
	}
	if _, up := plan("shop", 12); !up {
		t.Error("shop should give up")
	}
	if w, _ := plan("app", 2); w < 30*time.Second || w > 33*time.Second {
		t.Error(w)
	}
	if _, up := plan("app", 10); !up {
		t.Error("app should give up")
	}
}

func TestLimiter(t *testing.T) {
	now := time.Now()
	l := newLimiter(2, time.Second)
	l.now = func() time.Time { return now }
	if l.take("a") != 0 || l.take("a") != 0 || l.take("a") == 0 || l.take("b") != 0 {
		t.Fatal("burst")
	}
	now = now.Add(time.Second)
	if l.take("a") != 0 {
		t.Fatal("refill")
	}
	now = now.Add(time.Minute)
	if l.forget(); len(l.seen) != 0 {
		t.Fatal("forget")
	}
}

func TestVisitor(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "9.9.9.9:1"
	r.Header.Set("X-Forwarded-For", "1.1.1.1, 2.2.2.2")
	if got := visitor(r, false, ""); got != "9.9.9.9" {
		t.Error(got)
	}
	if got := visitor(r, true, ""); got != "2.2.2.2" {
		t.Error("must use the part the proxy added:", got)
	}
	r.Header.Set("CF-Connecting-IP", "3.3.3.3")
	if got := visitor(r, true, "CF-Connecting-IP"); got != "3.3.3.3" {
		t.Error("must use the header the host sets:", got)
	}
	if got := visitor(r, true, ""); got != "2.2.2.2" {
		t.Error("must ignore that header unless told to use it:", got)
	}
}
