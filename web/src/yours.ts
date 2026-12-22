// A gate for the visitor's own app: make it, prove the app is theirs, send to it, watch it work.
import {
  SERVER,
  Trouble,
  call,
  follow,
  gatePath,
  keep,
  mayBeAsleep,
  setClock,
  type Key,
  type NewGate,
  type State,
} from './api';
import { Book } from './book';
import { copyButton, h, say, setText } from './dom';
import { goCheck, nodeCheck, sendCurl } from './snippets';

const STORE = 'taopo.own';
type Own = Key & { url: string; sendUrl: string };

export class Yours {
  private own = keep.get<Own>(STORE);
  private secret = '';
  private state: State | null = null;
  private stream: ReturnType<typeof follow> | null = null;
  private desk = h('div.desk');
  private code = h('div.code');
  private tab = 0;
  private book: Book | null = null;
  private bits: { live: HTMLElement; send: HTMLElement; check: HTMLElement } | null = null;
  constructor(root: HTMLElement) {
    root.append(this.desk, this.code);
    this.drawCode();
    if (this.own) {
      this.drawGate();
      this.listen();
    } else this.drawForm();
  }

  private drawForm(note = '') {
    this.bits = null;
    this.book = null;
    const input = h('input', {
        id: 'url',
        type: 'url',
        name: 'url',
        placeholder: 'https://your-app.com/webhooks',
        autocomplete: 'url',
        required: true,
        spellcheck: false,
        'aria-describedby': 'url-help url-bad',
      }),
      bad = h('p.bad', { id: 'url-bad', role: 'alert' }, note),
      go = h('button.enamel', { type: 'submit' }, 'Make my gate');
    const f = h(
      'form',
      {
        noValidate: true,
        onsubmit: async (e: Event) => {
          e.preventDefault();
          if (go.disabled) return;
          bad.textContent = '';
          let url = input.value.trim();
          if (url && !/^https?:\/\//i.test(url)) {
            url = `https://${url}`;
            input.value = url;
          }
          if (!url || !URL.canParse(url)) {
            bad.textContent = 'Type the full address of your app, like https://your-app.com/webhooks.';
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            return;
          }
          input.removeAttribute('aria-invalid');
          go.disabled = true;
          setText(go, mayBeAsleep() ? 'Waking the server…' : 'Making it…');
          try {
            const g = await call<NewGate>('POST', '/api/gates', undefined, { url });
            this.own = { id: g.id, token: g.token, url: g.url ?? url, sendUrl: g.sendUrl };
            this.secret = g.secret;
            keep.set(STORE, this.own);
            this.drawGate();
            this.drawCode();
            this.listen();
            say('Your gate is made. Save its secret now, it is shown once.');
            this.desk.querySelector<HTMLElement>('h3')?.focus();
          } catch (x) {
            const t = x as Trouble;
            bad.textContent =
              t.status === 429 ? `${t.message} Try again in ${Math.max(1, t.wait)} s.` : t.message;
            go.disabled = false;
            setText(go, 'Make my gate');
          }
        },
      },
      h('label', { htmlFor: 'url' }, 'Where should Tao Po knock?'),
      h('div.ask', null, input, go),
      h(
        'p.help',
        { id: 'url-help' },
        'The address in your app that takes webhooks. Tao Po must be able to reach it from the internet.',
      ),
      bad,
    );
    this.desk.replaceChildren(
      f,
      h(
        'ul.terms',
        null,
        h('li', null, 'Takes any JSON up to 64 KB.'),
        h('li', null, 'Any 2xx answer within 10 seconds counts as delivered.'),
        h(
          'li',
          null,
          'If your app is down, it tries again after 5 s, 30 s, 2 min, 10 min, 1 hour and 6 hours, then once a day.',
        ),
        h('li', null, 'After 10 tries, a little over 3 days, it stops and keeps the message for you.'),
        h(
          'li',
          null,
          'This is a demo on a free server. It sleeps after 15 quiet minutes and does not knock while asleep. The next visit or message wakes it, which can take a minute.',
        ),
      ),
      h('img', {
        src: new URL('./art/yours.webp', import.meta.url).href,
        alt: '',
        width: 600,
        height: 560,
        loading: 'lazy',
        decoding: 'async',
      }),
    );
  }

  private drawGate() {
    const o = this.own!,
      live = h('p.live'),
      check = h('div.step'),
      send = h('div.step');
    const secret = h(
      'div.step',
      null,
      h('h4', null, 'The secret'),
      this.secret
        ? h(
            'div.key',
            null,
            h('code', { tabIndex: 0 }, this.secret),
            copyButton(() => this.secret, 'the secret'),
          )
        : null,
      h(
        'p',
        null,
        this.secret
          ? 'Shown only this once. Save it in your app’s settings as TAOPO_SECRET. Your app uses it to check the seal.'
          : 'It was shown once, when you made this gate. If you lost it, delete this gate and make a new one.',
      ),
    );
    const wipe = h('div.wipe');
    const ask = () => {
      const yes = h('button.link.bad', { type: 'button' }, 'Yes, delete it and its messages'),
        no = h('button.link', { type: 'button', onclick: idle }, 'Keep it');
      yes.onclick = async () => {
        yes.disabled = true;
        try {
          await call('DELETE', gatePath(o), o.token);
        } catch (e) {
          if (!(e instanceof Trouble && e.gone)) {
            wipe.append(h('p.bad', { role: 'alert' }, (e as Error).message));
            yes.disabled = false;
            return;
          }
        }
        this.forget();
        say('Gate deleted.');
        this.desk.querySelector('input')?.focus();
      };
      wipe.replaceChildren(yes, no);
      no.focus();
    };
    const idle = () => {
      wipe.replaceChildren(h('button.link', { type: 'button', onclick: ask }, 'Delete this gate'));
    };
    idle();
    const list = h('div.mail');
    this.book = new Book(list, false);
    this.bits = { live, send, check };
    this.desk.replaceChildren(
      h('h3', { tabIndex: -1 }, 'Your gate'),
      h('p.where', null, o.url),
      live,
      secret,
      check,
      send,
      h('h4', null, 'Messages'),
      list,
      wipe,
    );
    this.drawSteps();
  }
  private drawSteps() {
    const b = this.bits,
      o = this.own;
    if (!b || !o) return;
    const ok = !!this.state?.verified;
    if (b.check.dataset.ok !== String(ok)) {
      b.check.dataset.ok = String(ok);
      b.send.dataset.ok = String(ok);
      if (ok) {
        b.check.replaceChildren(
          h('h4', null, 'Your app said yes'),
          h('p', null, 'It answered with the challenge, so Tao Po knows it wants these messages.'),
        );
        b.send.replaceChildren(
          h('h4', null, 'Send your webhooks here'),
          h(
            'div.key',
            null,
            h('code', { tabIndex: 0 }, o.sendUrl),
            copyButton(() => o.sendUrl, 'the send address'),
          ),
          h('p', null, 'Keep this address private. Anyone who has it can send to your app.'),
        );
      } else {
        const go = h('button.enamel', { type: 'button' }, 'Check my app'),
          out = h('p.bad', { role: 'alert' });
        go.onclick = async () => {
          go.disabled = true;
          setText(go, mayBeAsleep() ? 'Waking the server…' : 'Knocking…');
          out.textContent = '';
          try {
            await call('POST', gatePath(o, '/verify'), o.token);
            say('Your app answered. The gate is ready.');
            if (this.state) {
              this.state = { ...this.state, verified: true };
              this.tab = 2;
              this.drawSteps();
              this.drawCode();
            }
          } catch (e) {
            const t = e as Trouble;
            out.textContent =
              t.status === 429 ? `${t.message} Try again in ${Math.max(1, t.wait)} s.` : t.message;
          }
          go.disabled = false;
          setText(go, 'Check my app');
        };
        b.check.replaceChildren(
          h('h4', null, 'Prove the app is yours'),
          h(
            'p',
            null,
            'Tao Po sends one test message with a challenge in it. Your app answers with the same challenge. The code on this page already does that.',
          ),
          go,
          out,
        );
        b.send.replaceChildren(
          h('h4', null, 'The send address'),
          h('p', null, 'It opens as soon as your app has answered.'),
        );
      }
    }
    const s = this.state;
    setText(
      b.live,
      !s
        ? 'Opening your gate. If the server was asleep, this can take a minute.'
        : !s.verified
          ? 'Waiting for your app to answer the check.'
          : `${s.counts.waiting} waiting, ${s.counts.delivered} delivered, ${s.counts.gaveUp} gave up.`,
    );
  }

  private listen() {
    this.stream?.stop();
    const o = this.own!;
    this.stream = follow(
      o,
      (s) => {
        setClock(s.now);
        const was = this.state?.verified;
        this.state = s;
        if (this.own && s.sendUrl) this.own.sendUrl = s.sendUrl;
        this.drawSteps();
        if (was !== s.verified) this.drawCode();
        this.book?.set(s, o);
      },
      (l, _next) => {
        if (l === 'gone') {
          this.forget('That gate is gone. Gates are deleted after 7 days without a message.');
        } else if (l === 'lost' && this.bits)
          setText(this.bits.live, 'The live line dropped. Connecting again…');
      },
    );
  }
  private forget(note = '') {
    this.stream?.stop();
    this.stream = null;
    this.own = null;
    this.secret = '';
    this.state = null;
    keep.set(STORE, null);
    this.drawForm(note);
    this.drawCode();
  }

  private drawCode() {
    const url = this.state?.verified && this.own ? this.own.sendUrl : `${SERVER}/in/your-key`,
      all: [string, string, string][] = [
        ['Node', nodeCheck, 'Runs as it is. Save it as app.mjs, set TAOPO_SECRET, then: node app.mjs'],
        ['Go', goCheck, 'Runs as it is. Save it as main.go, set TAOPO_SECRET, then: go run main.go'],
        [
          'Send with curl',
          sendCurl(url),
          'The answer is 202 and an ID, sent only after the message is saved. The Idempotency-Key is optional: send the same key twice and it is queued once.',
        ],
      ];
    const pre = h('pre', {
        tabIndex: 0,
        id: 'code-box',
        role: 'tabpanel',
        'aria-labelledby': `tab-${this.tab}`,
      }),
      note = h('p.help'),
      bar = h('div.tabs', { role: 'tablist', 'aria-label': 'Code examples' });
    const pick = (i: number, focus = false) => {
      this.tab = i;
      [...bar.children].forEach((b, k) => {
        b.setAttribute('aria-selected', String(k === i));
        (b as HTMLElement).tabIndex = k === i ? 0 : -1;
      });
      pre.setAttribute('aria-labelledby', `tab-${i}`);
      paintCode(pre, all[i]![1]);
      pre.classList.toggle('wrap', i === 2);
      setText(note, all[i]![2]);
      pre.scrollTo(0, 0);
      if (focus) (bar.children[i] as HTMLElement).focus();
    };
    all.forEach(([n], i) =>
      bar.append(
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            id: `tab-${i}`,
            'aria-controls': 'code-box',
            onclick: () => pick(i),
            onkeydown: (e: KeyboardEvent) => {
              const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (d) {
                e.preventDefault();
                pick((i + d + all.length) % all.length, true);
              }
            },
          },
          n,
        ),
      ),
    );
    this.code.replaceChildren(
      h('h3', null, 'Check the seal, answer the knock'),
      h(
        'div.codehead',
        null,
        bar,
        copyButton(() => all[this.tab]![1], 'the code'),
      ),
      pre,
      note,
    );
    pick(this.tab);
  }
}

/** Only comments and strings get a colour: enough to find your way. */
function paintCode(pre: HTMLElement, code: string) {
  pre.replaceChildren();
  const re = /(\/\/[^\n]*|^#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)/gm;
  let at = 0;
  for (const m of code.matchAll(re)) {
    pre.append(code.slice(at, m.index));
    pre.append(h(m[1] ? 'i' : 'b', null, m[0]));
    at = m.index + m[0].length;
  }
  pre.append(code.slice(at));
}
