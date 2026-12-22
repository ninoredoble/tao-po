// The contract in docs/api.md, and nothing more.
export interface Try {
  n: number;
  at: string;
  status: number;
  ms: number;
  note: string;
  nextTryAt: string | null;
}
export interface Message {
  id: string;
  seq: number;
  body: unknown;
  bodyCut?: boolean;
  status: 'waiting' | 'knocking' | 'delivered' | 'gave_up';
  createdAt: string;
  deliveredAt: string | null;
  nextTryAt: string | null;
  tries: Try[];
}
export interface State {
  id: string;
  kind: 'shop' | 'app';
  url: string | null;
  verified: boolean;
  open: boolean | null;
  sendUrl: string;
  now: string;
  counts: { waiting: number; delivered: number; gaveUp: number };
  messages: Message[];
}
export interface NewGate {
  id: string;
  token: string;
  kind: string;
  url: string | null;
  verified: boolean;
  secret: string;
  sendUrl: string;
}
export interface Received {
  messageId: string;
  body: unknown;
  at: string;
  copies: number;
}
export interface Request1 {
  n: number;
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** Where the API is: another host when the page is built with VITE_API, else the page's own. */
const API = (import.meta.env.VITE_API ?? '').replace(/\/+$/, '');
export const SERVER = API || location.origin;

/** What went wrong, in a sentence that can be shown as it is. */
export class Trouble extends Error {
  constructor(
    text: string,
    public status: number,
    public wait = 0,
    public asleep = false,
  ) {
    super(text);
  }
  get gone() {
    return this.status === 404 || this.status === 401;
  }
  get down() {
    return this.status === 0 || this.status >= 500;
  }
}

// The free server sleeps after 15 quiet minutes, and the request that wakes it can wait a minute or more.
// So after a long silence, ask a harmless question first and let the real request go once that is answered.
const GIVE_UP = 150_000;
let heard = 0,
  rousing: Promise<void> | null = null;
/** When the page started waiting for the server to wake, or 0. */
export let wakingSince = 0;
export const mayBeAsleep = () => Date.now() - heard > 600_000;
const wake = () =>
  (rousing ??= rouse().finally(() => {
    rousing = null;
    wakingSince = 0;
  }));
async function rouse() {
  const start = (wakingSince = Date.now());
  for (let n = 0; ; n++) {
    const left = GIVE_UP - (Date.now() - start);
    if (left <= 0) throw new Trouble('The server did not wake up. Try again in a moment.', 0, 0, true);
    const stop = new AbortController(),
      t = setTimeout(() => stop.abort(), Math.min(left, 75_000));
    try {
      const r = await fetch(`${API}/api/health`, { signal: stop.signal, cache: 'no-store' });
      await r.text();
      if (r.ok || r.status === 429) {
        heard = Date.now();
        return;
      }
    } catch {
      /* still asleep, or no connection */
    } finally {
      clearTimeout(t);
    }
    await new Promise((r) => setTimeout(r, Math.min(10_000, 2000 * 1.5 ** n)));
  }
}

export async function call<R>(method: string, path: string, token?: string, body?: unknown): Promise<R> {
  if (mayBeAsleep()) await wake();
  let r: Response;
  const stop = new AbortController(),
    t = setTimeout(() => stop.abort(), 15000);
  try {
    r = await fetch(API + path, {
      method,
      signal: stop.signal,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Trouble('Tao Po’s server did not answer.', 0);
  } finally {
    clearTimeout(t);
  }
  heard = Date.now();
  const text = await r.text();
  let j: unknown = null;
  try {
    j = text ? JSON.parse(text) : null;
  } catch {
    /* a proxy page, not our server */
  }
  if (r.ok) return j as R;
  const said = (j as { error?: string } | null)?.error;
  throw new Trouble(
    said ?? (r.status >= 500 ? 'Tao Po’s server did not answer.' : `The server said no (${r.status}).`),
    j ? r.status : r.status >= 500 ? 0 : r.status,
    Number(r.headers.get('Retry-After')) || 0,
  );
}

export interface Key {
  id: string;
  token: string;
}
export const gatePath = (k: Key, rest = '') => `/api/gates/${encodeURIComponent(k.id)}${rest}`;

/** Remember gates between visits. Storage can be blocked, so it is only ever a help. */
export const keep = {
  get<R>(name: string): R | null {
    try {
      return JSON.parse(localStorage.getItem(name) ?? 'null') as R | null;
    } catch {
      return null;
    }
  },
  set(name: string, v: unknown) {
    try {
      v === null ? localStorage.removeItem(name) : localStorage.setItem(name, JSON.stringify(v));
    } catch {
      /* private window */
    }
  },
};

export type Line = 'live' | 'lost' | 'gone';
/** Follow a gate. Reconnects by itself, a little slower each time, and says how the line is. */
export function follow(k: Key, on: (s: State) => void, line: (l: Line, nextTry: number) => void) {
  let es: EventSource | null = null,
    tries = 0,
    timer = 0,
    over = false,
    paused = false,
    rest = 0,
    turn = 0;
  const again = () => {
    const wait = Math.min(15000, 1000 * 2 ** tries++);
    line('lost', Date.now() + wait);
    timer = window.setTimeout(open, wait);
  };
  const open = async () => {
    const mine = ++turn;
    clearTimeout(timer);
    es?.close();
    if (mayBeAsleep()) {
      const up = await wake().then(
        () => true,
        () => false,
      );
      if (over || paused || mine !== turn) return;
      if (!up) return again();
    }
    es = new EventSource(`${API}${gatePath(k, '/events')}?token=${encodeURIComponent(k.token)}`);
    es.onmessage = (e) => {
      tries = 0;
      heard = Date.now();
      line('live', 0);
      on(JSON.parse(e.data as string) as State);
    };
    es.onerror = async () => {
      es?.close();
      if (over || paused) return;
      // the stream cannot say why it closed; an ordinary request can
      try {
        const s = await call<State>('GET', gatePath(k), k.token);
        if (over) return;
        on(s);
      } catch (e) {
        if (over) return;
        if (e instanceof Trouble && e.gone) {
          over = true;
          line('gone', 0);
          return;
        }
      }
      if (paused) return;
      again();
    };
  };
  // A tab nobody has looked at for five minutes lets go of the line, so a free server can sleep.
  const seen = () => {
    clearTimeout(rest);
    if (document.hidden) {
      rest = window.setTimeout(() => {
        paused = true;
        clearTimeout(timer);
        es?.close();
      }, 300_000);
    } else if (paused && !over) {
      paused = false;
      tries = 0;
      void open();
    }
  };
  document.addEventListener('visibilitychange', seen);
  seen();
  void open();
  return {
    stop() {
      over = true;
      clearTimeout(rest);
      document.removeEventListener('visibilitychange', seen);
      es?.close();
      clearTimeout(timer);
    },
    now() {
      if (over || paused || es?.readyState === EventSource.OPEN) return;
      clearTimeout(timer);
      es?.close();
      void open();
    },
  };
}

let skew = 0; // our clock against the server's
export const setClock = (serverNow: string) => {
  skew = Date.parse(serverNow) - Date.now();
};
export const serverTime = () => Date.now() + skew;
export const local = (iso: string) => Date.parse(iso) - skew;

export interface Order {
  number: string;
  item: string;
  amount: number | null;
}
export function readOrder(m: { body: unknown; seq?: number }): Order {
  const b = (m.body && typeof m.body === 'object' ? m.body : {}) as Record<string, unknown>,
    n = b.order ?? b.id ?? m.seq;
  return {
    number: String(n ?? '').slice(0, 18),
    item: typeof b.item === 'string' ? b.item : typeof b.type === 'string' ? b.type : '',
    amount: typeof b.amount === 'number' ? b.amount : null,
  };
}
