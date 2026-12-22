# Tao Po API

A **gate** is one receiving app. A **message** waits in that gate's line. A **try** is one delivery attempt.

Messages for a gate are delivered strictly in the order they came. While the gate is closed only the first in line knocks; the rest wait behind it. Everything below is JSON. In a browser it answers to its own page, and to the one site named by `PAGE_URL`. Errors are `{"error":"plain sentence"}` with a 4xx or 5xx status. A gate that expired, was deleted, or is asked for with the wrong token answers 404.

## Gates

`POST /api/gates` with `{}` makes a practice gate, whose receiving app is a small shop that Tao Po runs. With `{"url":"https://..."}` it makes a gate for the caller's own app, with `kind` set to `app`.

```json
{"id":"g_…","token":"shown once","kind":"shop","url":null,"verified":true,
 "secret":"whsec_…","sendUrl":"https://host/in/k_…"}
```

`token` proves ownership. Send it as `Authorization: Bearer <token>` to every `/api/gates/{id}` route. A gate for the caller's own app starts with `verified:false`.

`GET /api/gates/{id}` returns the **state**:

```json
{"id":"g_…","kind":"shop","url":null,"verified":true,"open":false,"sendUrl":"…","now":"2026-12-23T01:02:03.004Z",
 "counts":{"waiting":3,"delivered":4,"gaveUp":0},
 "messages":[{"id":"msg_…","seq":7,"body":{"type":"order.paid","order":1042,"item":"Rice, 5 kg","amount":480},
   "status":"waiting","createdAt":"…","deliveredAt":null,"nextTryAt":"…","tries":[
     {"n":1,"at":"…","status":503,"ms":4,"note":"Closed","nextTryAt":"…"}]}]}
```

- `status` is `waiting`, `knocking` (a try is in flight), `delivered` or `gave_up`. `nextTryAt` is null unless it is first in line and waiting for its next try.
- `messages` holds the newest 50, oldest first. `tries` is oldest first. `status` 0 in a try means no reply (timeout, refused); `note` says it in plain words.
- `open` is only for `kind:"shop"`, else null.

`GET /api/gates/{id}/events?token=…` is a server-sent event stream. Each `data:` line is a full state, sent at once and after every change.

- A body over 2 KB comes as a string holding its first 2 KB, with `"bodyCut":true` on the message.
- If Tao Po itself stops during a try, that try keeps status 0 and the note `Tao Po stopped before an answer came`. The message is tried again within 20 seconds of the server coming back.

`GET /api/gates/{id}/messages/{messageId}/request` returns the request of the newest try, exactly as it was signed: `{"n":3,"url":"…","headers":{"webhook-id":"…"},"body":"…"}`.

`GET /api/health` returns `{"ok":true}` when the server can reach its database.

## Practice shop

- `PUT /api/gates/{id}/shop` with `{"open":true|false}`. Opening also makes the first in line knock again right away. A new practice gate starts closed. Add `"loseNextAnswer":true` and the shop will take the next message but hang up before answering, so Tao Po sends it again and the shop has a repeat to ignore.
- `POST /api/gates/{id}/orders` with `{}` puts one sample order in line, the same way `sendUrl` does. Returns `202 {"id":"msg_…"}`.
- `GET /api/gates/{id}/shop` returns what the shop itself recorded, apart from Tao Po's own records: `{"open":true,"received":[{"messageId":"msg_…","body":{…},"at":"…","copies":1}]}`. `copies` above 1 means a repeat arrived and the shop ignored it.

A practice gate tries again after 3, 6, 12, 20, then every 30 seconds, and gives up after 12 tries.

## Your own app

(Putting a message back in line works for practice gates too.)

- `POST /api/gates/{id}/verify` sends a signed `{"type":"taopo.verify","challenge":"…"}` to the URL. The app proves it wants the messages by answering 2xx with the challenge in the body. Returns `{"verified":true}` or a 422 error that says what came back.
- `POST /in/{key}` takes any JSON up to 64 KB. The reply is `202 {"id":"msg_…"}`, sent only after the message is saved. Until an own-app gate is verified the answer is 403. `Idempotency-Key: <text>` makes repeats return the first message's id instead of queueing twice.
- `POST /api/gates/{id}/messages/{messageId}/retry` puts a `gave_up` message back in line. It keeps its number, so it goes ahead of newer ones.
- `DELETE /api/gates/{id}` removes the gate and everything in it.

An own-app gate tries again after 5 s, 30 s, 2 min, 10 min, 1 h, 6 h, then every 24 h, and gives up after 10 tries.

Each delivery carries `webhook-id`, `webhook-timestamp` and `webhook-signature` headers, following the [Standard Webhooks](https://www.standardwebhooks.com/) scheme: `v1,` + base64(HMAC-SHA256(secret, `id.timestamp.body`)), where the secret is the base64 part after `whsec_`. Any 2xx within 10 seconds counts as delivered.

## Limits

Practice gates are deleted after 24 hours, own-app gates after 7 days without a message. There are per-visitor limits; going over gives 429 with `Retry-After`.
