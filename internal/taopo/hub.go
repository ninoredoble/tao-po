package taopo

import (
	"context"
	"sync"
	"time"
)

// hub passes "this gate changed" from PostgreSQL to the pages watching that gate, and to
// the couriers. It goes through the database so it also works with several servers.
type hub struct {
	mu   sync.Mutex
	subs map[string]map[chan struct{}]struct{}
}

func newHub() *hub { return &hub{subs: map[string]map[chan struct{}]struct{}{}} }

func (h *hub) subscribe(gateID string) (<-chan struct{}, func()) {
	// Room for one: a slow page gets "something changed" once, then reads the newest state.
	ch := make(chan struct{}, 1)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.subs[gateID] == nil {
		h.subs[gateID] = map[chan struct{}]struct{}{}
	}
	h.subs[gateID][ch] = struct{}{}
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.subs[gateID], ch)
		if len(h.subs[gateID]) == 0 {
			delete(h.subs, gateID)
		}
	}
}

// tell wakes the watchers of one gate, or of all gates when gateID is empty.
func (h *hub) tell(gateID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, set := range h.subs {
		if gateID != "" && id != gateID {
			continue
		}
		for ch := range set {
			select {
			case ch <- struct{}{}:
			default:
			}
		}
	}
}

func (a *App) listen(ctx context.Context) {
	for ctx.Err() == nil {
		if err := a.listenOnce(ctx); err != nil && ctx.Err() == nil {
			a.log.Error("listen", "err", err)
			sleep(ctx, time.Second)
		}
	}
}

func (a *App) listenOnce(ctx context.Context) error {
	pooled, err := a.store.db.Acquire(ctx)
	if err != nil {
		return err
	}
	conn := pooled.Hijack() // a listening connection must not go back into the pool
	defer conn.Close(context.WithoutCancel(ctx))
	if _, err := conn.Exec(ctx, "LISTEN "+channel); err != nil {
		return err
	}
	// Changes made while nobody was listening were missed, so everyone looks again.
	a.hub.tell("")
	a.courier.poke()
	for {
		n, err := conn.WaitForNotification(ctx)
		if err != nil {
			return err
		}
		a.hub.tell(n.Payload)
		a.courier.poke()
	}
}
