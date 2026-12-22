package taopo

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// shop is the practice app on the other side of the gate. Tao Po reaches it the way it
// reaches any app: a signed HTTP request. It never looks at Tao Po's tables.
type shop struct{ db *pgxpool.Pool }

func (s *shop) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return
	}
	var secret string
	var open bool
	err = s.db.QueryRow(ctx, `SELECT secret, open FROM shop.shops WHERE gate_id = $1`, id).Scan(&secret, &open)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		w.WriteHeader(http.StatusNotFound)
		return
	case err != nil:
		w.WriteHeader(http.StatusInternalServerError)
		return
	case !open:
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if verify(secret, r.Header, body, time.Now()) != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	// Seen this id before? Count the copy, but do not take the order again.
	_, err = s.db.Exec(ctx, `INSERT INTO shop.received (gate_id, message_id, body) VALUES ($1,$2,$3)
		ON CONFLICT (gate_id, message_id) DO UPDATE SET copies = shop.received.copies + 1`, id, r.Header.Get("webhook-id"), body)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	var lose bool
	err = s.db.QueryRow(ctx, `UPDATE shop.shops SET lose_next_answer = false WHERE gate_id = $1 AND lose_next_answer RETURNING true`, id).Scan(&lose)
	if lose && err == nil {
		panic(http.ErrAbortHandler) // hangs up: the order is taken, but the caller never hears so
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *shop) set(ctx context.Context, id string, open, loseNext bool) error {
	_, err := s.db.Exec(ctx, `UPDATE shop.shops SET open = $2, lose_next_answer = $3 WHERE gate_id = $1`, id, open, loseNext)
	return err
}

type receivedView struct {
	MessageID string          `json:"messageId"`
	Body      json.RawMessage `json:"body"`
	At        time.Time       `json:"at"`
	Copies    int             `json:"copies"`
}

func (s *shop) record(ctx context.Context, id string) (open bool, got []receivedView, err error) {
	if err = s.db.QueryRow(ctx, `SELECT open FROM shop.shops WHERE gate_id = $1`, id).Scan(&open); err != nil {
		return
	}
	rows, err := s.db.Query(ctx, `SELECT * FROM (SELECT message_id, body, at, copies FROM shop.received WHERE gate_id = $1 ORDER BY at DESC LIMIT 50) r ORDER BY at`, id)
	if err != nil {
		return
	}
	got, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (v receivedView, err error) {
		var body []byte
		err = r.Scan(&v.MessageID, &body, &v.At, &v.Copies)
		v.Body = body
		return
	})
	if got == nil {
		got = []receivedView{}
	}
	return
}
