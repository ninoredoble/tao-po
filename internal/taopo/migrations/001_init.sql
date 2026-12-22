CREATE TABLE gates (
  id          text PRIMARY KEY,
  token_hash  bytea NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('shop', 'app')),
  url         text,
  verified    boolean NOT NULL,
  secret      text NOT NULL,
  send_key    text NOT NULL UNIQUE,
  last_seq    bigint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  used_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'app') = (url IS NOT NULL))
);

CREATE TABLE messages (
  id            text PRIMARY KEY,
  gate_id       text NOT NULL REFERENCES gates ON DELETE CASCADE,
  seq           bigint NOT NULL,
  -- The exact bytes received. The signature covers these, so they are never re-encoded.
  body          bytea NOT NULL,
  idem_key      text,
  status        text NOT NULL DEFAULT 'waiting'
                CHECK (status IN ('waiting', 'knocking', 'delivered', 'gave_up')),
  tries         int NOT NULL DEFAULT 0,
  -- Tries used since it last joined the line; a message put back in line starts again.
  spent         int NOT NULL DEFAULT 0,
  next_try_at   timestamptz NOT NULL DEFAULT now(),
  -- A worker holds a message until this time. If the worker dies, another may take it.
  lease_until   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  delivered_at  timestamptz,
  UNIQUE (gate_id, seq),
  UNIQUE (gate_id, idem_key)
);

-- The line itself: finding who is first, and who is due.
CREATE INDEX messages_line ON messages (gate_id, seq) WHERE status IN ('waiting', 'knocking');
CREATE INDEX messages_due ON messages (next_try_at) WHERE status IN ('waiting', 'knocking');

CREATE TABLE tries (
  message_id   text NOT NULL REFERENCES messages ON DELETE CASCADE,
  n            int NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  finished     boolean NOT NULL DEFAULT false,
  status       int NOT NULL DEFAULT 0,
  ms           int NOT NULL DEFAULT 0,
  note         text NOT NULL DEFAULT 'Tao Po stopped before an answer came',
  next_try_at  timestamptz,
  PRIMARY KEY (message_id, n)
);

-- The practice shop is a separate app. It keeps its own records and shares nothing
-- with the tables above except the gate's id and the signing secret it was given.
CREATE SCHEMA shop;

CREATE TABLE shop.shops (
  gate_id  text PRIMARY KEY,
  secret   text NOT NULL,
  open     boolean NOT NULL DEFAULT false
);

CREATE TABLE shop.received (
  gate_id     text NOT NULL REFERENCES shop.shops ON DELETE CASCADE,
  message_id  text NOT NULL,
  body        bytea NOT NULL,
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  copies      int NOT NULL DEFAULT 1,
  PRIMARY KEY (gate_id, message_id)
);
