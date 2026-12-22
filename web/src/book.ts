// The notebooks: one line per message, and behind each line every try and the signed request itself.
import {
  Trouble,
  call,
  gatePath,
  local,
  readOrder,
  type Key,
  type Message,
  type Received,
  type Request1,
  type State,
} from './api';
import { h, nth, pesos, say, setText, span, time } from './dom';

interface Row {
  tr: HTMLTableRowElement;
  cells: HTMLElement[];
  btn: HTMLButtonElement;
  more: HTMLTableRowElement | null;
  sig: string;
}
const SHOWN = 8;

export class Book {
  private rows = new Map<string, Row>();
  private body = h('tbody');
  private state: State | null = null;
  private key: Key | null = null;
  private got: Received[] = [];
  private asked = '';
  private all = false;
  private foot: HTMLElement;
  private empty: HTMLElement;
  private table: HTMLTableElement;
  private busy = false;
  private again = false;
  constructor(
    root: HTMLElement,
    private shop: boolean,
  ) {
    const th = (t: string, c = '') => h('th', { scope: 'col', className: c }, t);
    this.table = h(
      'table',
      { className: shop ? 'book both' : 'book' },
      h(
        'caption.only-ears',
        null,
        shop ? 'Tao Po’s notebook beside the shop’s own notebook' : 'Messages sent to your gate',
      ),
      h(
        'thead',
        null,
        shop
          ? h(
              'tr.owner',
              null,
              h('th', { scope: 'colgroup', colSpan: 4 }, 'Tao Po’s notebook'),
              h('th', { scope: 'colgroup', colSpan: 1, className: 'theirs' }, 'The shop’s notebook'),
            )
          : null,
        shop
          ? h('tr', null, th('Order'), th('Came'), th('Knocks'), th('Let in'), th('Wrote down', 'theirs'))
          : h('tr', null, th('Message'), th('Came'), th('Tries'), th('Answered')),
      ),
      this.body,
    );
    this.empty = h(
      'p.empty',
      null,
      shop
        ? 'Opening the notebooks…'
        : 'Nothing has come yet. Send the curl example and it will show up here.',
    );
    this.foot = h('p.foot');
    this.table.hidden = true;
    root.append(this.empty, h('div.spread', null, this.table), this.foot);
  }

  set(s: State, k: Key) {
    if (this.key?.id !== k.id) {
      this.rows.forEach((r) => {
        r.tr.remove();
        r.more?.remove();
      });
      this.rows.clear();
      this.got = [];
      this.asked = '';
    }
    this.state = s;
    this.key = k;
    this.draw();
    if (this.shop) void this.askShop();
  }
  /** The shop's side comes from the shop, never worked out from Tao Po's. */
  private async askShop() {
    const s = this.state!,
      sig = `${s.counts.delivered}|${s.messages.reduce((n, m) => n + m.tries.length, 0)}`;
    if (sig === this.asked) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    this.asked = sig;
    try {
      const r = await call<{ received: Received[] }>('GET', gatePath(this.key!, '/shop'), this.key!.token);
      this.got = r.received;
      this.draw();
    } catch {
      this.asked = '';
    }
    this.busy = false;
    if (this.again) {
      this.again = false;
      void this.askShop();
    }
  }

  private draw() {
    const s = this.state!,
      ms = s.messages,
      show = this.all ? ms : ms.slice(-SHOWN);
    this.table.hidden = !ms.length;
    this.empty.hidden = !!ms.length;
    if (!ms.length && this.shop)
      setText(this.empty, 'Both notebooks are empty. Send an order from the counter above.');
    const live = new Set(show.map((m) => m.id));
    this.rows.forEach((r, id) => {
      if (!live.has(id)) {
        r.tr.remove();
        r.more?.remove();
        this.rows.delete(id);
      }
    });
    let after: HTMLElement | null = null;
    for (const m of show) {
      let r = this.rows.get(m.id);
      if (!r) {
        r = this.make(m);
        this.rows.set(m.id, r);
      }
      if (after ? after.nextElementSibling !== r.tr : this.body.firstElementChild !== r.tr)
        after ? after.after(r.tr) : this.body.prepend(r.tr);
      if (r.more && r.tr.nextElementSibling !== r.more) r.tr.after(r.more);
      after = r.more ?? r.tr;
      this.fill(r, m);
    }
    if (this.watch && this.rows.has(this.watch)) {
      const id = this.watch;
      this.watch = '';
      this.open(id);
    }
    const hidden = ms.length - show.length,
      twice = this.got.filter((g) => g.copies > 1),
      extra = twice.reduce((n, g) => n + g.copies - 1, 0);
    this.foot.replaceChildren();
    if (this.shop && ms.length) {
      const match = ms.filter((m) => m.status === 'delivered'),
        both = match.filter((m) => this.got.some((g) => g.messageId === m.id)).length;
      this.foot.append(
        h(
          'span',
          null,
          match.length
            ? both === match.length
              ? `${match.length === 1 ? 'The one order let in is' : `All ${match.length} orders let in here are`} in the shop’s notebook too.`
              : `${both} of ${match.length} let in are in the shop’s notebook so far.`
            : 'Nothing has been let in yet, so the shop’s side is blank.',
          ` ${extra === 0 ? 'No repeats came.' : extra === 1 ? 'One repeat came and the shop ignored it.' : `${extra} repeats came and the shop ignored them.`}`,
        ),
      );
    }
    if (this.shop && ms.length && !this.repeating)
      this.foot.append(
        h('button.link', { type: 'button', onclick: () => void this.repeat() }, 'Make an order come twice'),
      );
    if (hidden > 0 || (this.all && ms.length > SHOWN))
      this.foot.append(
        h(
          'button.link',
          {
            type: 'button',
            onclick: () => {
              this.all = !this.all;
              this.draw();
            },
          },
          this.all ? 'Show fewer' : `Show ${hidden} older`,
        ),
      );
  }

  private repeating = false;
  /** Opens the shop, but makes it hang up right after taking the next order. Tao Po hears no answer and knocks again. */
  private async repeat() {
    const key = this.key!;
    this.repeating = true;
    this.draw();
    try {
      await call('PUT', gatePath(key, '/shop'), key.token, { open: true, loseNextAnswer: true });
      const sent = await call<{ id: string }>('POST', gatePath(key, '/orders'), key.token, {});
      this.watch = sent.id;
      say('Order sent. The shop will take it, but the line will drop before it can answer.');
    } catch (e) {
      say((e as Error).message);
      this.table.after(h('p.bad', { role: 'alert' }, (e as Error).message));
    }
    this.repeating = false;
    this.draw();
  }
  private watch = '';

  private make(m: Message): Row {
    const o = readOrder(m),
      btn = h(
        'button.row',
        { type: 'button', 'aria-expanded': 'false' },
        h('b', null, o.number),
        h('span', null, this.shop ? o.item : o.item || m.id),
      );
    const c = [
      h('td', { 'data-h': 'Came' }),
      h('td', { 'data-h': this.shop ? 'Knocks' : 'Tries' }),
      h('td', { 'data-h': this.shop ? 'Let in' : 'Answered' }),
      ...(this.shop ? [h('td.theirs', { 'data-h': 'Shop wrote' })] : []),
    ];
    const tr = h('tr', null, h('th', { scope: 'row' }, btn), ...c),
      r: Row = { tr, cells: c, btn, more: null, sig: '' };
    btn.onclick = () => this.toggle(m.id);
    return r;
  }
  private fill(r: Row, m: Message) {
    const [came, tries, inn, theirs] = r.cells as [HTMLElement, HTMLElement, HTMLElement, HTMLElement?];
    setText(came, time(m.createdAt));
    setText(tries, m.tries.length ? String(m.tries.length) : 'in line');
    setText(
      inn,
      m.status === 'delivered'
        ? time(m.deliveredAt!)
        : m.status === 'gave_up'
          ? 'gave up'
          : m.status === 'knocking'
            ? 'knocking'
            : 'waiting',
    );
    r.tr.className = m.status;
    if (theirs) {
      const g = this.got.find((x) => x.messageId === m.id);
      setText(
        theirs,
        g
          ? `${readOrder({ body: g.body }).number} at ${time(g.at)}${g.copies > 1 ? `, came ${g.copies} times, kept 1` : ''}`
          : '–',
      );
      theirs.classList.toggle('blank', !g);
      if (!g) theirs.setAttribute('aria-label', 'nothing yet');
      else theirs.removeAttribute('aria-label');
    }
    if (r.more) {
      const sig = `${m.tries.length}${m.status}`;
      if (sig !== r.sig) {
        r.sig = sig;
        void this.detail(r, m);
      }
    }
  }
  open(id: string) {
    const r = this.rows.get(id);
    if (r && !r.more) this.toggle(id);
  }
  get first() {
    return this.state?.messages.slice(-SHOWN)[0]?.id;
  }
  private toggle(id: string) {
    const r = this.rows.get(id),
      m = this.state?.messages.find((x) => x.id === id);
    if (!r || !m) return;
    if (r.more) {
      r.more.remove();
      r.more = null;
      r.sig = '';
      r.btn.setAttribute('aria-expanded', 'false');
      return;
    }
    const td = h('td', { colSpan: this.shop ? 5 : 4 });
    r.more = h('tr.more', null, td);
    r.tr.after(r.more!);
    r.btn.setAttribute('aria-expanded', 'true');
    this.fill(r, m);
  }

  private async detail(r: Row, m: Message) {
    const box = r.more!.firstElementChild as HTMLElement,
      word = this.shop ? 'knock' : 'try',
      list = h('ol.tries');
    m.tries.forEach((t, i) => {
      const ok = t.status >= 200 && t.status < 300,
        live = m.status === 'knocking' && i === m.tries.length - 1,
        gap = i ? Date.parse(t.at) - Date.parse(m.tries[i - 1]!.at) : 0;
      list.append(
        h(
          'li',
          { className: ok ? 'ok' : live ? 'live' : 'no' },
          h('b', null, `${nth(t.n)} ${word}`),
          h(
            'span',
            null,
            time(t.at),
            i ? h('em', null, ` ${span(Math.round(gap / 1000) * 1000)} later`) : null,
          ),
          h(
            'span',
            null,
            live ? 'Waiting for an answer ' : ok ? (this.shop ? 'Let in' : 'Delivered') : t.note,
            t.status ? h('code', null, String(t.status)) : ' ',
            live ? null : `${t.ms} ms`,
          ),
        ),
      );
    });
    if (m.status === 'waiting' && m.nextTryAt)
      list.append(
        h(
          'li.next',
          null,
          h('b', null, `Next ${word}`),
          h('span', null, time(local(m.nextTryAt))),
          h('span', null, this.shop ? 'if the gate is still closed' : 'if it still does not answer'),
        ),
      );
    const left = h(
      'div',
      null,
      h('h3', null, m.tries.length ? `Every ${word}, and what came back` : 'Still in line'),
      m.tries.length ? list : h('p', null, 'Only the first in line knocks. This one has not had its turn.'),
    );
    const o = readOrder(m);
    if (this.shop && o.amount !== null)
      left.append(h('p.what', null, `${o.item}, ${pesos(o.amount)}. A sample order.`));
    if (m.status === 'gave_up') {
      const b = h('button.enamel.small', { type: 'button' }, 'Put it back in line'),
        msg = h('p.bad', { role: 'alert' });
      b.onclick = async () => {
        b.disabled = true;
        try {
          await call('POST', gatePath(this.key!, `/messages/${m.id}/retry`), this.key!.token);
          say('Back in line.');
        } catch (e) {
          msg.textContent = (e as Error).message;
          b.disabled = false;
        }
      };
      left.append(b, msg);
    }
    const right = h(
      'div.letter',
      null,
      h('h3', null, this.shop ? 'What the last knock carried' : 'What the last try carried'),
    );
    const old = box.querySelector('.letter');
    const wasOpen = !!box.querySelector<HTMLDetailsElement>('details[open]');
    box.replaceChildren(h('div.pair', null, left, m.tries.length ? (old ?? right) : null));
    if (!m.tries.length) return;
    try {
      const q = await call<Request1>(
          'GET',
          gatePath(this.key!, `/messages/${m.id}/request`),
          this.key!.token,
        ),
        H = Object.fromEntries(Object.entries(q.headers).map(([k, v]) => [k.toLowerCase(), v]));
      right.append(
        h(
          'dl',
          null,
          h('dt', null, 'Its ID'),
          h(
            'dd',
            null,
            h('code', null, H['webhook-id'] ?? m.id),
            h('span', null, `The same on every ${word}, so a repeat can be spotted.`),
          ),
          h('dt', null, 'The time'),
          h(
            'dd',
            null,
            h('code', null, H['webhook-timestamp'] ?? ''),
            h(
              'span',
              null,
              H['webhook-timestamp']
                ? `That is ${time(Number(H['webhook-timestamp']) * 1000)}. An old copy cannot pass as a new one.`
                : '',
            ),
          ),
          h('dt', null, 'A seal'),
          h(
            'dd',
            null,
            h('code', null, H['webhook-signature'] ?? ''),
            h(
              'span',
              null,
              `Made from the ID, the time, the ${this.shop ? 'order' : 'message'} and a secret that only Tao Po and ${this.shop ? 'the shop' : 'your app'} know. Change one letter and it no longer fits.`,
            ),
          ),
        ),
        h(
          'details',
          { open: wasOpen },
          h('summary', null, `See the whole request, ${word} ${q.n}`),
          h(
            'pre',
            { tabIndex: 0 },
            `POST ${q.url}\n${Object.entries(q.headers)
              .map(([k, v]) => `${k}: ${v}`)
              .join('\n')}\n\n${q.body}`,
          ),
        ),
      );
    } catch (e) {
      right.append(
        h(
          'p',
          null,
          e instanceof Trouble && e.status === 404 ? 'The request is not ready yet.' : (e as Error).message,
        ),
      );
    }
    if (r.more?.contains(box)) box.replaceChildren(h('div.pair', null, left, right));
  }
}
