# Tao Po

*"Tao po!"* is what you call out at someone's gate in the Philippines, until somebody opens.

When an app is down, the messages sent to it can get lost. Tao Po saves each one and keeps knocking until the app answers. It is a small webhook delivery service, with a practice shop you can open and close to watch it work.

**Try it: https://ninoredoble.github.io/tao-po/** The server is on a free plan and sleeps when nobody visits, so the first visit can take a minute to wake it.

![Three puppets with orders wait at a closed gate, and a cat sleeps behind it](docs/preview.png)

## Run it

You need Docker.

```sh
docker compose --profile app up --build
```

Then open http://localhost:8090.

To work on it, with Go 1.27 and Node 24:

```sh
docker compose up -d --wait db
(cd web && npm ci && npm run build)
ALLOW_LOCAL=1 go run ./cmd/taopo     # lets a gate point at http://localhost
```

## How it works

- **Saved before accepted.** The sender gets `202` only after the message is committed to PostgreSQL.
- **Strict order.** Numbers are handed out under a lock on the gate's row, so they commit in order. Only the first message in a line can be claimed.
- **Many workers, one claim.** `FOR UPDATE SKIP LOCKED` lets several servers share one database without handing out the same message.
- **A dead worker lets go.** A claim is a lease. If the server dies, the lease runs out and the message is tried again. A late answer from the old try cannot change the message.
- **At least once.** If a connection drops before the answer comes back, the message is sent again with the same ID. The receiver uses the ID to skip repeats. The practice shop shows how.
- **Signed.** Deliveries follow the [Standard Webhooks](https://www.standardwebhooks.com/) scheme.
- **Live.** PostgreSQL `LISTEN/NOTIFY` tells the server what changed, and server-sent events pass it to the page.

People choose where messages go, so the service refuses private and reserved addresses. It checks the address it is about to dial, after DNS. It also does not follow redirects, and sends nothing until the app has answered a challenge.

The API is in [docs/api.md](docs/api.md).

## Where it runs

- The page is on GitHub Pages, so it opens at once. `.github/workflows/pages.yml` builds it with `VITE_API` set to the server's address.
- The server is on Render's free plan and the database on Neon's. `render.yaml` lists the settings. `PAGE_URL` names the page's address: only that site may call the API from a browser, and the server's own front door sends visitors there.
- Without those two settings, one server gives you both the page and the API. That is how it runs on your computer.
- The server sleeps after 15 quiet minutes and does not knock while asleep. Saved messages stay in the database and go out after it wakes.

## Tests

```sh
go test -race ./...
scripts/kill-test.sh
```

The second one kills the server with `kill -9` about every second while messages are being sent, then checks that every accepted message reached the shop in order.

## Limits

- One slow or closed app holds up its own line, by design. It never holds up another app's.
- Signing secrets are stored as they are, because the server needs them to sign. Anyone who can read the database can read them.
- Request limits are kept in memory, so each server counts separately.

## Credits

Typefaces: Protest Strike, Alegreya Sans and Sometype Mono, under the SIL Open Font License (`web/public/font-licences`). 3D with [Three.js](https://threejs.org/).
