package taopo

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrations embed.FS

const channel = "taopo_gate"

var (
	errNotFound = errors.New("not found")
	errFull     = errors.New("line is full")
)

type store struct{ db *pgxpool.Pool }

type gate struct {
	ID       string
	Kind     string
	URL      *string
	Verified bool
	Secret   string
	SendKey  string
}

func (s *store) migrate(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		// One server at a time, when several start together.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(7280)`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())`); err != nil {
			return err
		}
		files, err := fs.Glob(migrations, "migrations/*.sql")
		if err != nil {
			return err
		}
		for _, f := range files {
			tag, err := tx.Exec(ctx, `INSERT INTO migrations (name) VALUES ($1) ON CONFLICT DO NOTHING`, f)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				continue
			}
			sql, err := migrations.ReadFile(f)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(sql)); err != nil {
				return fmt.Errorf("%s: %w", f, err)
			}
		}
		return nil
	})
}

func hashToken(t string) []byte { h := sha256.Sum256([]byte(t)); return h[:] }

func (s *store) createGate(ctx context.Context, url *string) (gate, string, error) {
	g := gate{ID: newID("g_"), Kind: "shop", URL: url, Verified: url == nil, Secret: newSecret(), SendKey: newID("k_")}
	if url != nil {
		g.Kind = "app"
	}
	token := newID("t_")
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO gates (id, token_hash, kind, url, verified, secret, send_key) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
			g.ID, hashToken(token), g.Kind, g.URL, g.Verified, g.Secret, g.SendKey)
		if err == nil && g.Kind == "shop" {
			_, err = tx.Exec(ctx, `INSERT INTO shop.shops (gate_id, secret) VALUES ($1,$2)`, g.ID, g.Secret)
		}
		return err
	})
	return g, token, err
}

// owned returns the gate only when the token fits. A wrong token and a missing gate look the same.
func (s *store) owned(ctx context.Context, id, token string) (gate, error) {
	var g gate
	var hash []byte
	err := s.db.QueryRow(ctx, `SELECT id, kind, url, verified, secret, send_key, token_hash FROM gates WHERE id = $1`, id).
		Scan(&g.ID, &g.Kind, &g.URL, &g.Verified, &g.Secret, &g.SendKey, &hash)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && subtle.ConstantTimeCompare(hash, hashToken(token)) != 1 {
		return gate{}, errNotFound
	}
	return g, err
}

func (s *store) byKey(ctx context.Context, key string) (gate, error) {
	var g gate
	err := s.db.QueryRow(ctx, `SELECT id, kind, url, verified, secret, send_key FROM gates WHERE send_key = $1`, key).
		Scan(&g.ID, &g.Kind, &g.URL, &g.Verified, &g.Secret, &g.SendKey)
	if errors.Is(err, pgx.ErrNoRows) {
		return g, errNotFound
	}
	return g, err
}

// accept puts a message at the end of the line and returns its id once it is committed.
//
// Updating the gate's row takes a lock that lasts until commit, so numbers are handed out
// and committed in the same order. Without it, message 8 could become visible before 7.
func (s *store) accept(ctx context.Context, gateID string, body []byte, idem *string, room int) (string, error) {
	id := newID("msg_")
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		var seq int64
		err := tx.QueryRow(ctx, `UPDATE gates SET last_seq = last_seq + 1, used_at = now() WHERE id = $1 RETURNING last_seq`, gateID).Scan(&seq)
		if errors.Is(err, pgx.ErrNoRows) {
			return errNotFound
		} else if err != nil {
			return err
		}
		if idem != nil {
			var old string
			err := tx.QueryRow(ctx, `SELECT id FROM messages WHERE gate_id = $1 AND idem_key = $2`, gateID, *idem).Scan(&old)
			if err == nil {
				id = old
				return nil
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}
		var waiting int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM messages WHERE gate_id = $1 AND status IN ('waiting','knocking')`, gateID).Scan(&waiting); err != nil {
			return err
		}
		if waiting >= room {
			return errFull
		}
		if _, err := tx.Exec(ctx, `INSERT INTO messages (id, gate_id, seq, body, idem_key) VALUES ($1,$2,$3,$4,$5)`, id, gateID, seq, body, idem); err != nil {
			return err
		}
		return notify(ctx, tx, gateID)
	})
	return id, err
}

type execer interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func notify(ctx context.Context, q execer, gateID string) error {
	var none any
	return q.QueryRow(ctx, `SELECT pg_notify($1, $2)::text`, channel, gateID).Scan(&none)
}

// job is one message a worker has taken from the front of a line.
type job struct {
	MsgID  string
	N      int
	Spent  int
	At     time.Time
	Body   []byte
	GateID string
	Kind   string
	URL    *string
	Secret string
}

// claim takes up to limit messages that are first in their line and due.
//
// SKIP LOCKED lets several workers do this at once without waiting on each other. The
// lease covers a worker that dies while holding a message: once it runs out, the message
// is due again. That is also why a message can arrive twice.
func (s *store) claim(ctx context.Context, limit int, lease time.Duration) ([]job, error) {
	var jobs []job
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			WITH due AS (
				SELECT m.id FROM messages m JOIN gates g ON g.id = m.gate_id
				WHERE m.status IN ('waiting','knocking') AND m.next_try_at <= now()
				  AND (m.lease_until IS NULL OR m.lease_until < now()) AND g.verified
				  AND NOT EXISTS (SELECT 1 FROM messages e WHERE e.gate_id = m.gate_id AND e.seq < m.seq
				                  AND e.status IN ('waiting','knocking'))
				ORDER BY m.next_try_at LIMIT $1
				FOR UPDATE OF m SKIP LOCKED
			), taken AS (
				UPDATE messages m SET status = 'knocking', tries = tries + 1, spent = spent + 1, lease_until = now() + $2
				FROM due WHERE m.id = due.id RETURNING m.id, m.gate_id, m.tries, m.spent, m.body
			), noted AS (
				INSERT INTO tries (message_id, n) SELECT id, tries FROM taken RETURNING message_id, at
			)
			SELECT t.id, t.tries, t.spent, n.at, t.body, g.id, g.kind, g.url, g.secret
			FROM taken t JOIN noted n ON n.message_id = t.id JOIN gates g ON g.id = t.gate_id`, limit, lease)
		if err != nil {
			return err
		}
		jobs, err = pgx.CollectRows(rows, pgx.RowToStructByPos[job])
		if err != nil {
			return err
		}
		for _, j := range jobs {
			if err := notify(ctx, tx, j.GateID); err != nil {
				return err
			}
		}
		return nil
	})
	return jobs, err
}

type outcome struct {
	Status int
	Took   time.Duration
	Note   string
	Wait   time.Duration // until the next try; ignored when delivered or given up
	GiveUp bool
}

func (o outcome) ok() bool { return o.Status >= 200 && o.Status < 300 }

// finish records how a try went. The "tries = $n" test is a fence: a worker that lost its
// lease and answers late can fill in its own try, but cannot change the message any more.
func (s *store) finish(ctx context.Context, j job, o outcome) error {
	status := "waiting"
	var wait *time.Duration
	switch {
	case o.ok():
		status = "delivered"
	case o.GiveUp:
		status = "gave_up"
	default:
		wait = &o.Wait
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE tries SET finished = true, status = $3, ms = $4, note = $5, next_try_at = now() + $6::interval WHERE message_id = $1 AND n = $2`,
			j.MsgID, j.N, o.Status, o.Took.Milliseconds(), o.Note, wait); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE messages SET status = $3, lease_until = NULL,
			  next_try_at = COALESCE(now() + $4::interval, next_try_at),
			  delivered_at = CASE WHEN $3 = 'delivered' THEN now() END
			WHERE id = $1 AND tries = $2 AND status = 'knocking'`, j.MsgID, j.N, status, wait); err != nil {
			return err
		}
		return notify(ctx, tx, j.GateID)
	})
}

// nextDue says how long until something may need a worker.
func (s *store) nextDue(ctx context.Context) (time.Duration, error) {
	var sec *float64
	err := s.db.QueryRow(ctx, `SELECT extract(epoch FROM min(GREATEST(next_try_at, COALESCE(lease_until, next_try_at))) - now())::float8
		FROM messages WHERE status IN ('waiting','knocking') AND GREATEST(next_try_at, COALESCE(lease_until, next_try_at)) > now()`).Scan(&sec)
	if err != nil || sec == nil {
		return time.Hour, err
	}
	return time.Duration(*sec * float64(time.Second)), nil
}

// knockNow makes the first in line due at once.
func (s *store) knockNow(ctx context.Context, gateID string) error {
	_, err := s.db.Exec(ctx, `UPDATE messages SET next_try_at = now() WHERE status = 'waiting' AND id =
		(SELECT id FROM messages WHERE gate_id = $1 AND status IN ('waiting','knocking') ORDER BY seq LIMIT 1)`, gateID)
	if err != nil {
		return err
	}
	return notify(ctx, s.db, gateID)
}

func (s *store) requeue(ctx context.Context, gateID, msgID string) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE messages SET status = 'waiting', spent = 0, next_try_at = now() WHERE id = $1 AND gate_id = $2 AND status = 'gave_up'`, msgID, gateID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errNotFound
		}
		return notify(ctx, tx, gateID)
	})
}

func (s *store) markVerified(ctx context.Context, id string) error {
	if _, err := s.db.Exec(ctx, `UPDATE gates SET verified = true, used_at = now() WHERE id = $1`, id); err != nil {
		return err
	}
	return notify(ctx, s.db, id)
}

func (s *store) deleteGate(ctx context.Context, id string) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM shop.shops WHERE gate_id = $1`, id); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM gates WHERE id = $1`, id)
		return err
	})
}

func (s *store) sweep(ctx context.Context) error {
	_, err := s.db.Exec(ctx, `
		WITH old AS (DELETE FROM gates WHERE kind = 'shop' AND created_at < now() - interval '24 hours'
		                OR kind = 'app' AND used_at < now() - interval '7 days' RETURNING id)
		DELETE FROM shop.shops WHERE gate_id IN (SELECT id FROM old)`)
	return err
}

// ---- what people see

type tryView struct {
	N         int        `json:"n"`
	At        time.Time  `json:"at"`
	Status    int        `json:"status"`
	Ms        int        `json:"ms"`
	Note      string     `json:"note"`
	NextTryAt *time.Time `json:"nextTryAt"`
}

type messageView struct {
	ID          string          `json:"id"`
	Seq         int64           `json:"seq"`
	Body        json.RawMessage `json:"body"`
	BodyCut     bool            `json:"bodyCut,omitempty"`
	Status      string          `json:"status"`
	CreatedAt   time.Time       `json:"createdAt"`
	DeliveredAt *time.Time      `json:"deliveredAt"`
	NextTryAt   *time.Time      `json:"nextTryAt"`
	Tries       []tryView       `json:"tries"`
}

type countsView struct {
	Waiting   int `json:"waiting"`
	Delivered int `json:"delivered"`
	GaveUp    int `json:"gaveUp"`
}

type stateView struct {
	ID       string        `json:"id"`
	Kind     string        `json:"kind"`
	URL      *string       `json:"url"`
	Verified bool          `json:"verified"`
	Open     *bool         `json:"open"`
	SendURL  string        `json:"sendUrl"`
	Now      time.Time     `json:"now"`
	Counts   countsView    `json:"counts"`
	Messages []messageView `json:"messages"`
}

const previewBytes = 2 << 10

func (s *store) state(ctx context.Context, id string) (v stateView, err error) {
	v.Messages = []messageView{}
	// One snapshot, so the counts, messages and tries always agree with each other.
	err = pgx.BeginTxFunc(ctx, s.db, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		var key string
		err := tx.QueryRow(ctx, `SELECT g.id, g.kind, g.url, g.verified, g.send_key, s.open, clock_timestamp(),
			  count(m.id) FILTER (WHERE m.status IN ('waiting','knocking')),
			  count(m.id) FILTER (WHERE m.status = 'delivered'), count(m.id) FILTER (WHERE m.status = 'gave_up')
			FROM gates g LEFT JOIN shop.shops s ON s.gate_id = g.id LEFT JOIN messages m ON m.gate_id = g.id
			WHERE g.id = $1 GROUP BY g.id, s.open`, id).
			Scan(&v.ID, &v.Kind, &v.URL, &v.Verified, &key, &v.Open, &v.Now, &v.Counts.Waiting, &v.Counts.Delivered, &v.Counts.GaveUp)
		if errors.Is(err, pgx.ErrNoRows) {
			return errNotFound
		} else if err != nil {
			return err
		}
		v.SendURL = "/in/" + key
		rows, err := tx.Query(ctx, `
			SELECT m.id, m.seq, substring(m.body for $2), length(m.body) > $2, m.status, m.created_at, m.delivered_at,
			  CASE WHEN m.status = 'waiting' AND m.seq = (SELECT min(seq) FROM messages WHERE gate_id = $1 AND status IN ('waiting','knocking')) THEN m.next_try_at END,
			  COALESCE((SELECT jsonb_agg(jsonb_build_object('n', t.n, 'at', t.at, 'status', t.status, 'ms', t.ms, 'note', t.note, 'nextTryAt', t.next_try_at) ORDER BY t.n)
			    FROM tries t WHERE t.message_id = m.id AND (t.finished OR t.n < m.tries OR m.status <> 'knocking')), '[]')
			FROM messages m WHERE m.gate_id = $1 ORDER BY m.seq DESC LIMIT 50`, id, previewBytes)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m messageView
			var body []byte
			if err := rows.Scan(&m.ID, &m.Seq, &body, &m.BodyCut, &m.Status, &m.CreatedAt, &m.DeliveredAt, &m.NextTryAt, &m.Tries); err != nil {
				return err
			}
			m.Body = body
			if m.BodyCut { // half a JSON document is not JSON, so send its start as text
				m.Body, _ = json.Marshal(string(body))
			}
			v.Messages = append([]messageView{m}, v.Messages...)
		}
		return rows.Err()
	})
	return v, err
}

type requestView struct {
	N       int               `json:"n"`
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// lastRequest rebuilds the request of the newest try. The signature depends only on the
// id, the time and the body, all of which are stored, so it comes out the same.
func (s *store) lastRequest(ctx context.Context, g gate, msgID string) (requestView, error) {
	var v requestView
	var body []byte
	var at time.Time
	err := s.db.QueryRow(ctx, `SELECT m.body, t.n, t.at FROM messages m JOIN tries t ON t.message_id = m.id
		WHERE m.id = $1 AND m.gate_id = $2 ORDER BY t.n DESC LIMIT 1`, msgID, g.ID).Scan(&body, &v.N, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, errNotFound
	} else if err != nil {
		return v, err
	}
	v.Body = string(body)
	v.Headers, err = signedHeaders(g.Secret, msgID, at, body)
	return v, err
}
