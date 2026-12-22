package taopo

import (
	"math"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// limiter is a token bucket per key: burst at once, then one more every `every`.
type limiter struct {
	mu    sync.Mutex
	burst float64
	every time.Duration
	seen  map[string]bucket
	now   func() time.Time
}

type bucket struct {
	left float64
	at   time.Time
}

func newLimiter(burst int, every time.Duration) *limiter {
	return &limiter{burst: float64(burst), every: every, seen: map[string]bucket{}, now: time.Now}
}

// take returns zero if the key may go on, or how long it should wait.
func (l *limiter) take(key string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	b, ok := l.seen[key]
	if !ok {
		b = bucket{l.burst, now}
	}
	b.left = math.Min(l.burst, b.left+float64(now.Sub(b.at))/float64(l.every))
	b.at = now
	if b.left < 1 {
		l.seen[key] = b
		return time.Duration((1 - b.left) * float64(l.every))
	}
	b.left--
	l.seen[key] = b
	return 0
}

// forget drops keys that have been quiet long enough to be full again.
func (l *limiter) forget() {
	l.mu.Lock()
	defer l.mu.Unlock()
	full := time.Duration(l.burst * float64(l.every))
	for k, b := range l.seen {
		if l.now().Sub(b.at) > full {
			delete(l.seen, k)
		}
	}
}

// visitor is the address to limit by. The header can be faked, so it is only read when
// the server is known to sit behind a proxy, and then only the part that proxy added.
//
// Some hosts put several proxies in front, so the last part is their own machine. They set a
// header with the visitor's address instead, and header names it.
func visitor(r *http.Request, behindProxy bool, header string) string {
	if header != "" {
		if ip := net.ParseIP(r.Header.Get(header)); ip != nil {
			return network(ip)
		}
	}
	if behindProxy {
		parts := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
		if ip := net.ParseIP(strings.TrimSpace(parts[len(parts)-1])); ip != nil {
			return network(ip)
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return network(net.ParseIP(host))
}

// network treats an IPv6 /64 as one visitor, since one home usually has a whole /64.
func network(ip net.IP) string {
	if ip == nil {
		return "unknown"
	}
	if ip.To4() == nil {
		return ip.Mask(net.CIDRMask(64, 128)).String()
	}
	return ip.String()
}
