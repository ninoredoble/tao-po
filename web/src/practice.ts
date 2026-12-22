// The practice shop on the first screen. It makes a real gate, sends real orders, and shows what comes back.
import {
  Trouble,
  call,
  follow,
  gatePath,
  keep,
  local,
  readOrder,
  setClock,
  wakingSince,
  type Key,
  type Line,
  type Message,
  type NewGate,
  type State,
} from './api';
import { $, nth, plural, say, setText } from './dom';
import { creak, knock, setSound, soundOn, thud } from './sound';
import type { Caller, Marks, Stage } from './stage/stage';
import { Tape } from './tape';

const STORE = 'taopo.practice';
type Saved = Key & { secret?: string };

export class Practice {
  key: Saved | null = null;
  state: State | null = null;
  private line: Line | 'starting' | 'down' | 'asleep' = 'starting';
  private retryAt = 0;
  private stream: ReturnType<typeof follow> | null = null;
  private stage: Stage | null = null;
  private tape = new Tape($<HTMLCanvasElement>('tape'));
  private pauseUntil = 0;
  private wanted: boolean | null = null;
  private knockShown = 0;
  private seenTries = new Map<string, number>();
  private marks: Marks | null = null;
  private tries = 0;
  constructor(private onState: (s: State, k: Key) => void) {
    $('sign').onclick = () => this.flip();
    $('order').onclick = () => this.send();
    this.drag();
    $('sound').onclick = async () => {
      const v = !soundOn();
      await setSound(v);
      $('sound').setAttribute('aria-pressed', String(v));
      if (v) {
        knock(1);
        setTimeout(() => knock(0.8), 170);
      }
    };
    setInterval(() => this.words(), 200);
    void this.begin();
    addEventListener('online', () => {
      if (this.line === 'asleep') void this.begin();
      else this.stream?.now();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.state) this.paint(true);
    });
  }

  /** The show arrives after the page does; until then everything already works without it. */
  attach(s: Stage) {
    this.stage = s;
    s.onStrike = (f) => {
      knock(f);
      this.knockShown = Date.now();
    };
    s.onArrive = thud;
    s.onGate = creak;
    s.onFrame = (m) => this.place(m);
    if (this.state) this.paint(true);
    this.words();
  }

  /** No 3D on this device: a still picture, and the words carry the rest. */
  still() {
    this.flat = true;
    this.words();
  }
  private flat = false;

  private async begin() {
    const old = keep.get<Saved>(STORE);
    this.line = 'starting';
    this.words();
    try {
      let k = old,
        s: State | null = null,
        expired = false;
      if (k?.id && k.token) {
        try {
          s = await call<State>('GET', gatePath(k), k.token);
        } catch (e) {
          if (e instanceof Trouble && e.gone) {
            k = null;
            expired = true;
          } else throw e;
        }
      } else k = null;
      if (!k) {
        const g = await call<NewGate>('POST', '/api/gates', undefined, {});
        k = { id: g.id, token: g.token };
        keep.set(STORE, k);
      }
      this.key = k;
      this.tries = 0;
      const quiet =
        !s || (s.counts.waiting === 0 && !s.messages.some((m) => Date.now() - Date.parse(m.createdAt) < 6e5));
      if (quiet && s?.open !== false) await call('PUT', gatePath(k, '/shop'), k.token, { open: false });
      this.listen();
      const more = quiet ? 3 : 3 - s!.messages.length; // left in a hurry last time? finish setting up
      for (let i = 0; i < more; i++) {
        await call('POST', gatePath(k, '/orders'), k.token, {});
        if (i < more - 1) await new Promise((r) => setTimeout(r, 900));
      }
      if (expired)
        this.tell('Your last practice gate was more than 24 hours old, so this is a new one.', 9000);
    } catch (e) {
      this.trouble(e as Trouble);
    }
  }
  private trouble(e: Trouble) {
    if (e.status === 429) {
      const w = Math.max(3, e.wait || 20);
      this.line = this.state ? this.line : 'down';
      this.pauseUntil = Date.now() + w * 1000;
      this.tell(`${e.message} Try again in ${w} s.`, w * 1000);
      if (!this.key) {
        this.retryAt = this.pauseUntil;
        setTimeout(() => this.begin(), w * 1000);
      }
      return;
    }
    if (e.asleep && !this.stream) {
      this.line = 'asleep'; // it has had its tries; the next one is the visitor's
      say('The server did not wake up. Use the Try again button.');
    } else if (!this.key || !this.state) {
      const w = Math.min(30, 3 * 2 ** this.tries++);
      this.line = 'down';
      this.retryAt = Date.now() + w * 1000;
      clearTimeout(this.again);
      this.again = window.setTimeout(() => this.begin(), w * 1000);
      say('Tao Po’s own server is not answering. This page will keep trying.');
    } else this.tell(e.message, 6000);
    this.words();
  }
  private again = 0;
  private listen() {
    this.stream?.stop();
    this.stream = follow(
      this.key!,
      (s) => {
        setClock(s.now);
        const back = this.line !== 'live';
        this.line = 'live';
        const was = this.state;
        this.state = s;
        this.paint(document.hidden || (back && !!was));
        this.news(was, s);
        this.onState(s, this.key!);
        this.words();
      },
      (l, next) => {
        if (l === 'gone') {
          keep.set(STORE, null);
          this.state = null;
          this.key = null;
          void this.begin();
          return;
        }
        this.line = l;
        this.retryAt = next;
        this.words();
      },
    );
  }

  private flipping = false;
  async flip(open = !this.state?.open) {
    if (!this.key || !this.state || this.flipping) return;
    this.flipping = true;
    this.wanted = open;
    this.words();
    try {
      await call('PUT', gatePath(this.key, '/shop'), this.key.token, { open });
    } catch (e) {
      this.wanted = null;
      this.trouble(e as Trouble);
    }
    this.flipping = false;
    this.wanted = null;
    this.words();
  }
  private async send() {
    const b = $<HTMLButtonElement>('order');
    if (this.line === 'asleep') return void this.begin();
    if (!this.key || b.getAttribute('aria-disabled') === 'true') return;
    b.classList.add('pressed');
    setTimeout(() => b.classList.remove('pressed'), 160);
    try {
      await call('POST', gatePath(this.key, '/orders'), this.key.token, {});
      say('Order sent and saved.');
    } catch (e) {
      this.trouble(e as Trouble);
    }
  }

  /** The bolt can be dragged aside, or the gate just clicked. */
  private drag() {
    const g = $('gate');
    let x0 = 0,
      moved = 0,
      down = false;
    const W = () => Math.max(50, innerWidth * 0.06);
    g.addEventListener('pointerdown', (e) => {
      down = true;
      x0 = e.clientX;
      moved = 0;
      g.setPointerCapture(e.pointerId);
    });
    g.addEventListener('pointermove', (e) => {
      if (!down) return;
      moved = e.clientX - x0;
      if (this.stage) this.stage.boltDrag = this.state?.open ? 0 : Math.max(0, Math.min(1, moved / W()));
    });
    const up = (ok: boolean) => {
      if (!down) return;
      down = false;
      const far = moved / W();
      if (this.stage) this.stage.boltDrag = 0;
      if (ok && (Math.abs(moved) < 8 || (!this.state?.open && far > 0.55))) void this.flip();
    };
    g.addEventListener('pointerup', () => up(true));
    g.addEventListener('pointercancel', () => up(false));
  }

  private caller(m: Message, first: boolean): Caller {
    const o = readOrder(m);
    return {
      id: m.id,
      seq: m.seq,
      number: o.number,
      item: o.item,
      tries: m.tries.length,
      first,
      nextTryAt: m.nextTryAt ? local(m.nextTryAt) : null,
    };
  }
  private paint(now = false) {
    const s = this.state;
    if (!s) return;
    this.tape.set(s);
    if (!this.stage) return;
    const line = s.messages
        .filter((m) => m.status === 'waiting' || m.status === 'knocking')
        .map((m, i) => this.caller(m, i === 0)),
      done = s.messages
        .filter((m) => m.status === 'delivered')
        .slice(-5)
        .map((m) => this.caller(m, false));
    this.stage.show(
      {
        open: !!s.open,
        line,
        delivered: done,
        gaveUp: new Set(s.messages.filter((m) => m.status === 'gave_up').map((m) => m.id)),
      },
      now,
    );
  }

  private news(a: State | null, b: State) {
    const no = (m?: Message) => (m ? `Order ${readOrder(m).number}` : 'An order');
    if (a && a.open !== b.open) {
      const went = b.counts.delivered - a.counts.delivered,
        left = b.counts.waiting;
      this.letIn = left ? went : 0;
      say(
        !b.open
          ? 'The gate is closed.'
          : left
            ? `The gate is open. ${plural(left + went, 'order')} going in.`
            : went
              ? `The gate is open. ${plural(went, 'order')} let in.`
              : 'The gate is open. Nobody was waiting.',
      );
    } else if (a && b.counts.delivered > a.counts.delivered) {
      this.letIn += b.counts.delivered - a.counts.delivered;
      if (!b.counts.waiting) {
        say(`${plural(this.letIn, 'order')} let in, in the order they came. Nobody is waiting.`);
        this.letIn = 0;
      }
    } else if (a && b.counts.gaveUp > a.counts.gaveUp)
      say(
        `${no(b.messages.filter((m) => m.status === 'gave_up').at(-1))} was refused 12 times. Tao Po gave up on it.`,
      );
    for (const m of b.messages) {
      const n = m.tries.length,
        was = this.seenTries.get(m.id) ?? 0;
      if (n > was && m.status === 'waiting' && a) {
        const t = m.tries.at(-1)!;
        say(
          `${no(m)}, ${nth(n)} knock. ${t.note}.${m.nextTryAt ? ` Next knock in ${Math.max(1, Math.round((local(m.nextTryAt) - Date.now()) / 1000))} seconds.` : ''}`,
          true,
        );
      }
      this.seenTries.set(m.id, n);
    }
  }

  private letIn = 0;

  private toldWaking = false;
  private told = '';
  private toldUntil = 0;
  private tell(t: string, ms: number) {
    this.told = t;
    this.toldUntil = Date.now() + ms;
    say(t);
    this.words();
  }

  /** Every sentence on the first screen, from the newest facts. */
  private words() {
    const now = Date.now(),
      s = this.state,
      note = $('note'),
      b = $<HTMLButtonElement>('order'),
      sign = $('sign'),
      left = Math.max(1, Math.ceil((this.retryAt - now) / 1000));
    // a server that is awake answers long before this
    const waited = wakingSince ? Math.floor((now - wakingSince) / 1000) : 0,
      waking = waited >= 3;
    if (waking && !this.toldWaking) say('Waking up the free server. This can take a minute or more.');
    this.toldWaking = waking;
    const text = waking
      ? !navigator.onLine
        ? 'You seem to be offline. This page keeps trying for a while.'
        : waited < 60
          ? `The free server was asleep. Waking it can take a minute. ${waited}\u00a0s so far.`
          : `Still waking up. This is slower than usual. ${waited}\u00a0s so far.`
      : this.line === 'asleep'
        ? 'The server did not wake up this time. Check your internet, then try again.'
        : this.line === 'down' && now < this.pauseUntil
          ? this.told
          : this.line === 'down'
            ? `Tao Po’s own server isn’t answering. This page knocks too: next try in ${left} s.`
            : this.line === 'lost'
              ? `The live line dropped. Connecting again${left > 1 ? ` in ${left} s` : ''}. Saved orders are safe.`
              : now < this.toldUntil
                ? this.told
                : '';
    note.hidden = !text;
    setText(note, text);
    const wait = Math.ceil((this.pauseUntil - now) / 1000),
      off = (!this.key && this.line !== 'asleep') || this.line === 'down' || wait > 0;
    b.setAttribute('aria-disabled', String(off));
    setText(b, wait > 0 ? `Wait ${wait} s` : this.line === 'asleep' ? 'Try again' : 'Send a sample order');
    const open = this.wanted ?? s?.open ?? false;
    setText(
      $('sign-name'),
      s
        ? open
          ? 'The gate is open (bukas). Close it.'
          : 'The gate is closed (sarado). Open it.'
        : 'The gate',
    );
    sign.toggleAttribute('disabled', !s);
    $('gate').classList.toggle('open', !!open);
    $('gate').classList.toggle('off', !s);
    $('top').classList.toggle('is-open', !!open);
    setText($('sign-hint'), !s ? '' : this.marks?.beside ? 'Flip' : open ? 'Flip to close' : 'Flip to open');
    setText($('gate-hint'), open ? 'Close the gate' : 'Slide the bolt to open');
    const c = s?.counts;
    this.tally(
      c
        ? [
            c.waiting ? `${c.waiting} waiting outside` : 'Nobody waiting',
            `${c.delivered} let in`,
            c.gaveUp ? `${c.gaveUp} gave up` : '',
          ].filter(Boolean)
        : this.line === 'starting'
          ? [waking ? 'Getting ready…' : 'Setting up your practice shop…']
          : [],
    );
    const bub = $('bubble'),
      first = s?.messages.find((m) => m.status === 'waiting' || m.status === 'knocking');
    let t = '',
      loud = false;
    if (s && first && !s.open && (this.flat || this.marks?.first === first.id)) {
      const last = first.tries.at(-1),
        next = first.nextTryAt ? local(first.nextTryAt) - now : 0;
      if (now - this.knockShown < 1100 || first.status === 'knocking') {
        t = 'Tao po!';
        loud = true;
      } else if (last && this.line !== 'live')
        t = `${nth(last.n)} knock: ${last.note.toLowerCase()}.\nNo news since.`;
      else if (last)
        t = `${nth(last.n)} knock: ${last.note.toLowerCase()}.\n${next > 0 ? `Again in ${Math.ceil(next / 1000)} s.` : 'Knocking…'}`;
    }
    const idle = !!s?.open && !first && !this.marks?.busy && this.line === 'live';
    if (idle) t = s!.counts.delivered ? 'All in.\nSend me one more?' : 'Bukas! We’re open.';
    bub.classList.toggle('cat', idle);
    setText(bub, t);
    bub.classList.toggle('loud', loud);
    bub.classList.toggle('there', !!t);
  }

  private tally(parts: string[]) {
    const t = $('tally'),
      sig = parts.join('|');
    if (t.dataset.t !== sig) {
      t.dataset.t = sig;
      t.replaceChildren(
        ...parts.map((p) => {
          const e = document.createElement('span');
          e.textContent = p;
          const c = document.createElement('span');
          c.className = 'only-ears';
          c.textContent = '. ';
          e.append(c);
          return e;
        }),
      );
    }
  }
  private put = { bubble: '', gate: '', sign: '' };
  private place(m: Marks) {
    this.marks = m;
    const set = (id: 'bubble' | 'gate' | 'sign', css: string) => {
      if (this.put[id] !== css) {
        this.put[id] = css;
        $(id).style.cssText = css;
      }
    };
    if (m.head ?? !m.busy)
      set(
        'bubble',
        `--x:${Math.round((m.head ?? m.cat).x)}px;--y:${Math.round(m.head ? m.head.y : Math.min(m.cat.y, m.sign.y - 12))}px`,
      ); // the cat's words stay clear of the sign
    set(
      'gate',
      `left:${Math.round(m.gate.x)}px;top:${Math.round(m.gate.y)}px;width:${Math.round(m.gate.w)}px;height:${Math.round(m.gate.h)}px;--bx:${Math.round(m.bolt.x - m.gate.x)}px;--by:${Math.round(m.bolt.y - m.gate.y)}px`,
    );
    set(
      'sign',
      `left:${Math.round(m.sign.x)}px;top:${Math.round(m.sign.y)}px;width:${Math.round(m.sign.w)}px;height:${Math.round(m.sign.h)}px;--ty:${Math.round(m.sign.h - 9)}px`,
    );
    $('sign').classList.toggle('beside', m.beside);
  }
}
