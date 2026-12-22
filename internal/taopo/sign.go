package taopo

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Signing follows the Standard Webhooks scheme: HMAC-SHA256 over "id.timestamp.body".

const (
	secretPrefix = "whsec_"
	maxSkew      = 5 * time.Minute
)

func newSecret() string {
	b := make([]byte, 24)
	rand.Read(b) // never fails; it panics if the system has no randomness
	return secretPrefix + base64.StdEncoding.EncodeToString(b)
}

func newID(prefix string) string {
	b := make([]byte, 20)
	rand.Read(b)
	return prefix + strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b))
}

func sign(secret, id string, at time.Time, body []byte) (string, error) {
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, secretPrefix))
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(id + "." + strconv.FormatInt(at.Unix(), 10) + "."))
	mac.Write(body)
	return "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil)), nil
}

func signedHeaders(secret, id string, at time.Time, body []byte) (map[string]string, error) {
	sig, err := sign(secret, id, at, body)
	if err != nil {
		return nil, err
	}
	return map[string]string{
		"content-type":      "application/json",
		"user-agent":        "TaoPo/1",
		"webhook-id":        id,
		"webhook-timestamp": strconv.FormatInt(at.Unix(), 10),
		"webhook-signature": sig,
	}, nil
}

// verify is what a receiving app does before it trusts a message.
func verify(secret string, h http.Header, body []byte, now time.Time) error {
	id := h.Get("webhook-id")
	sec, err := strconv.ParseInt(h.Get("webhook-timestamp"), 10, 64)
	if id == "" || err != nil {
		return errors.New("missing webhook headers")
	}
	at := time.Unix(sec, 0)
	if d := now.Sub(at); d > maxSkew || d < -maxSkew {
		return errors.New("timestamp is too old or too new")
	}
	want, err := sign(secret, id, at, body)
	if err != nil {
		return err
	}
	// The header may list several signatures while a secret is being changed.
	for _, got := range strings.Fields(h.Get("webhook-signature")) {
		if hmac.Equal([]byte(got), []byte(want)) {
			return nil
		}
	}
	return errors.New("signature does not match")
}
