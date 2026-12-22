type Kid = Node | string | null | false | undefined;
/** h('button.red', { onclick }, 'Send') */
type Named<S> = S extends `${infer N}.${string}` ? N : S;
type El<S> = Named<S> extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[Named<S>] : HTMLElement;
export function h<S extends string>(
  tag: S,
  props: Record<string, unknown> | null = null,
  ...kids: Kid[]
): El<S> {
  const [name, ...cls] = tag.split('.'),
    e = document.createElement(name!) as HTMLElement;
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e && !k.includes('-') && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter((x): x is Node | string => x !== null && x !== undefined && x !== false));
  return e as El<S>;
}
export const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
export const setText = (e: HTMLElement, t: string) => {
  if (e.textContent !== t) e.textContent = t;
};

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
export const time = (iso: string | number) => clock.format(new Date(iso));
export const nth = (n: number) => {
  const t = n % 100,
    e = t > 10 && t < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${e}`;
};
export const pesos = (n: number) => `₱${n.toLocaleString('en-PH')}`;
export function span(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  const hr = Math.round(m / 60);
  return hr < 36 ? `${hr} hours` : `${Math.round(hr / 24)} days`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const saySlot = () => $('say');
let lastSaid = 0,
  queued = 0;
/** Tell screen readers, politely. `soft` news is dropped if something was said just before. */
export function say(t: string, soft = false) {
  const now = Date.now();
  if (soft && now - lastSaid < 9000) return;
  lastSaid = now;
  clearTimeout(queued);
  saySlot().textContent = '';
  queued = window.setTimeout(() => {
    saySlot().textContent = t;
  }, 60);
}

export function copyButton(get: () => string, what: string) {
  const b = h('button.copy', { type: 'button', 'aria-label': `Copy ${what}` }, 'Copy');
  let t = 0;
  b.onclick = async () => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(get());
    } catch {
      ok = false;
    }
    b.textContent = ok ? 'Copied' : 'Select it by hand';
    say(ok ? `Copied ${what}` : 'Copying is blocked here. Select the text by hand.');
    clearTimeout(t);
    t = window.setTimeout(() => {
      b.textContent = 'Copy';
    }, 2200);
  };
  return b;
}
