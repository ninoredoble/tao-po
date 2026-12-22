export const nodeCheck = `import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

// the secret is the part after "whsec_"
const key = Buffer.from(process.env.TAOPO_SECRET.slice(6), 'base64');

function fromTaoPo(headers, body) {
  const id = headers['webhook-id'], at = headers['webhook-timestamp'];
  if (!id || Math.abs(Date.now() / 1000 - at) > 300) return false;
  const want = createHmac('sha256', key)
    .update(\`\${id}.\${at}.\${body}\`).digest();
  return String(headers['webhook-signature']).split(' ').some((s) => {
    const got = Buffer.from(s.slice(3), 'base64'); // after "v1,"
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

const seen = new Set(); // use your database for this

createServer(async (req, res) => {
  let body = '';
  for await (const part of req.setEncoding('utf8')) body += part;
  if (!fromTaoPo(req.headers, body)) return res.writeHead(401).end();

  const message = JSON.parse(body);
  if (message.type === 'taopo.verify') return res.end(message.challenge);

  // the same ID again is a repeat: say yes, do nothing
  if (!seen.has(req.headers['webhook-id'])) {
    seen.add(req.headers['webhook-id']);
    console.log('new message', message);
  }
  res.writeHead(204).end();
}).listen(3000);
`;

export const goCheck = `package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

func fromTaoPo(key []byte, h http.Header, body []byte) bool {
	id, at := h.Get("webhook-id"), h.Get("webhook-timestamp")
	sent, err := strconv.ParseInt(at, 10, 64)
	if err != nil || time.Since(time.Unix(sent, 0)).Abs() > 5*time.Minute {
		return false
	}
	m := hmac.New(sha256.New, key)
	m.Write([]byte(id + "." + at + "."))
	m.Write(body)
	for _, s := range strings.Fields(h.Get("webhook-signature")) {
		got, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(s, "v1,"))
		if err == nil && hmac.Equal(got, m.Sum(nil)) {
			return true
		}
	}
	return false
}

func main() {
	// the secret is the part after "whsec_"
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(os.Getenv("TAOPO_SECRET"), "whsec_"))
	if err != nil {
		log.Fatal(err)
	}
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil || !fromTaoPo(key, r.Header, body) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		var m struct{ Type, Challenge string }
		json.Unmarshal(body, &m)
		if m.Type == "taopo.verify" {
			io.WriteString(w, m.Challenge)
			return
		}
		// look up webhook-id first: the same ID again is a repeat
		log.Printf("%s %s", r.Header.Get("webhook-id"), body)
		w.WriteHeader(http.StatusNoContent)
	})
	log.Fatal(http.ListenAndServe(":3000", nil))
}
`;

export const sendCurl = (url: string) => `curl -X POST '${url}' \\
  -H 'Content-Type: application/json' \\
  -H 'Idempotency-Key: order-1042' \\
  -d '{"type":"order.paid","order":1042,"item":"Rice, 5 kg","amount":290}'
`;
