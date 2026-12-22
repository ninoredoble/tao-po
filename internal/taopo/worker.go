package taopo

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"sync"
	"time"
)

const (
	workers = 16
	// Longer than a try can last, so a healthy worker never loses its message.
	leaseTime = answerTime + 10*time.Second
)

var (
	shopWaits = []time.Duration{3 * time.Second, 6 * time.Second, 12 * time.Second, 20 * time.Second, 30 * time.Second}
	appWaits  = []time.Duration{5 * time.Second, 30 * time.Second, 2 * time.Minute, 10 * time.Minute, time.Hour, 6 * time.Hour, 24 * time.Hour}
)

const (
	shopTries = 12
	appTries  = 10
)

// plan says how long to wait after a failed try, or that it is time to give up.
func plan(kind string, spent int) (wait time.Duration, giveUp bool) {
	waits, most := shopWaits, shopTries
	if kind == "app" {
		waits, most = appWaits, appTries
	}
	if spent >= most {
		return 0, true
	}
	wait = waits[min(spent, len(waits))-1]
	if kind == "app" {
		// Up to a tenth more, so apps that fell over together are not all called back together.
		wait += rand.N(wait / 10)
	}
	return wait, false
}

type courier struct {
	store    *store
	public   *http.Client
	local    *http.Client // only for the practice shop, which listens on this machine
	shopBase string
	wake     chan struct{}
	log      *slog.Logger
}

func (c *courier) poke() {
	select {
	case c.wake <- struct{}{}:
	default:
	}
}

// run hands out messages until ctx ends, then waits for the tries already under way.
func (c *courier) run(ctx context.Context) {
	free := make(chan struct{}, workers)
	var wg sync.WaitGroup
	defer wg.Wait()
	for ctx.Err() == nil {
		room := workers - len(free)
		var jobs []job
		if room > 0 {
			var err error
			if jobs, err = c.store.claim(ctx, room, leaseTime); err != nil && ctx.Err() == nil {
				c.log.Error("claim", "err", err)
				sleep(ctx, time.Second)
				continue
			}
		}
		for _, j := range jobs {
			free <- struct{}{}
			wg.Go(func() {
				defer func() { <-free; c.poke() }()
				// Not ctx: a try that has started is allowed to end when the server is stopping.
				c.deliver(context.WithoutCancel(ctx), j)
			})
		}
		if len(jobs) > 0 {
			continue
		}
		// Wakes arrive for every change. The timer covers waits, leases, and a missed wake.
		wait := 5 * time.Second
		if due, err := c.store.nextDue(ctx); err == nil {
			wait = max(5*time.Millisecond, min(wait, due))
		}
		t := time.NewTimer(wait)
		select {
		case <-ctx.Done():
		case <-c.wake:
		case <-t.C:
		}
		t.Stop()
	}
}

func (c *courier) deliver(ctx context.Context, j job) {
	client, url := c.public, ""
	if j.Kind == "shop" {
		client, url = c.local, c.shopBase+"/shop/"+j.GateID
	} else {
		url = *j.URL
	}
	start := time.Now()
	status, _, err := post(ctx, client, url, j.Secret, j.MsgID, j.At, j.Body)
	o := outcome{Status: status, Took: time.Since(start), Note: "Received"}
	if err != nil {
		o.Status, o.Note = 0, explain(err)
	} else if !o.ok() {
		o.Note = explainStatus(status)
	}
	if !o.ok() {
		o.Wait, o.GiveUp = plan(j.Kind, j.Spent)
	}
	// If this never gets written, the lease runs out and the message is tried again.
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := c.store.finish(ctx, j, o); err != nil {
		c.log.Error("finish", "message", j.MsgID, "err", err)
	}
}

func post(ctx context.Context, client *http.Client, url, secret, id string, at time.Time, body []byte) (int, []byte, error) {
	headers, err := signedHeaders(secret, id, at, body)
	if err != nil {
		return 0, nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()
	// The status is the answer. Only a little of the body is read, whatever its size.
	answer, _ := io.ReadAll(io.LimitReader(res.Body, 16<<10))
	return res.StatusCode, answer, nil
}

func sleep(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}
