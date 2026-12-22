// A strip of paper that runs in real time. Every real try leaves a jolt at the moment it happened,
// so the growing gaps between knocks can be seen, and the next one can be seen coming.
import { local, type State } from './api';
import { time } from './dom';

interface Jolt {
  at: number;
  ok: boolean;
  status: number;
  n: number;
  key: string;
  gave: boolean;
}
const INK = '#1c2b26',
  RED = '#c92c14',
  GREEN = '#0f6b52',
  PAPER = '#fffaf0';

export class Tape {
  private x: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private jolts: Jolt[] = [];
  private next: { at: number; n: number } | null = null;
  private raf = 0;
  private timer = 0;
  private since = Date.now();
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private seen = true;
  constructor(private c: HTMLCanvasElement) {
    this.x = c.getContext('2d')!;
    new ResizeObserver(() => this.size()).observe(c);
    this.size();
    new IntersectionObserver((e) => {
      this.seen = e[0]!.isIntersecting;
      this.go();
    }).observe(c);
    document.addEventListener('visibilitychange', () => this.go());
    this.calm.addEventListener('change', () => this.go());
    this.go();
  }
  private size() {
    const d = Math.min(2, devicePixelRatio),
      r = this.c.getBoundingClientRect();
    this.W = r.width;
    this.H = r.height;
    this.c.width = Math.round(r.width * d);
    this.c.height = Math.round(r.height * d);
    this.x.setTransform(d, 0, 0, d, 0, 0);
    this.draw();
  }
  private go() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    if (document.hidden || !this.seen) return;
    if (this.calm.matches) {
      this.draw();
      this.timer = window.setTimeout(() => this.go(), 1000);
      return;
    }
    const f = () => {
      this.draw();
      this.raf = requestAnimationFrame(f);
    };
    f();
  }
  set(s: State) {
    this.jolts = [];
    let next: typeof this.next = null;
    for (const m of s.messages)
      for (const t of m.tries) {
        const ok = t.status >= 200 && t.status < 300;
        if (m.status === 'knocking' && t === m.tries.at(-1)) continue;
        this.jolts.push({
          at: local(t.at),
          ok,
          status: t.status,
          n: t.n,
          key: m.id,
          gave: m.status === 'gave_up' && t === m.tries.at(-1),
        });
      }
    const w = s.messages.find((m) => m.status === 'waiting' && m.nextTryAt);
    if (w) next = { at: local(w.nextTryAt!), n: w.tries.length + 1 };
    this.next = next;
    this.jolts.sort((a, b) => a.at - b.at);
    if (this.calm.matches) this.draw();
  }
  private draw() {
    const { x, W, H } = this;
    if (!W) return;
    const now = Date.now(),
      small = W < 620,
      pen = Math.round(W * (small ? 0.56 : 0.66)),
      pps = small ? 6.2 : 13.5,
      mid = H * 0.56,
      X = (t: number) => pen + ((t - now) / 1000) * pps;
    x.fillStyle = PAPER;
    x.fillRect(0, 0, W, H);
    // feed holes and ten-second lines, printed on the paper so they travel with it
    const from = now - (pen / pps) * 1000 - 2000,
      to = now + ((W - pen) / pps) * 1000 + 2000;
    x.fillStyle = 'rgba(28,43,38,.16)';
    for (let t = Math.ceil(from / 1000) * 1000; t < to; t += 1000) {
      const px = X(t),
        ten = t % 10000 === 0;
      if (ten) x.fillRect(px, 0, 1, H);
      else if (!small && t % 2000 === 0) x.fillRect(px, H - 5, 1, 5);
    }
    // the line itself: flat while nothing happens, jolted by each knock
    x.lineWidth = 2;
    x.lineJoin = 'round';
    x.strokeStyle = INK;
    x.beginPath();
    x.moveTo(Math.max(0, X(this.since - 3e5)), mid);
    const amp = H * 0.3,
      w = small ? 1.3 : 1.7;
    const vis = this.jolts.filter((j) => j.at > from - 4000 && j.at <= now + 200);
    for (const j of vis) {
      const p = X(j.at),
        a = j.ok ? amp * 0.62 : amp;
      x.lineTo(p - w * 2, mid);
      for (let i = 0; i < 3; i++) {
        const k = a * (1 - i * 0.24);
        x.lineTo(p + (i * 4 - 1) * w * 0.9, mid - k);
        x.lineTo(p + (i * 4 + 1) * w * 0.9, mid + k * 0.72);
      }
      x.lineTo(p + w * 11, mid);
    }
    x.lineTo(pen, mid);
    x.stroke();
    // what lies ahead
    x.setLineDash([2, 5]);
    x.strokeStyle = 'rgba(28,43,38,.45)';
    x.beginPath();
    x.moveTo(pen, mid);
    x.lineTo(W, mid);
    x.stroke();
    x.setLineDash([]);
    const F = (z: number, b = true) => {
      x.font = `${b ? 800 : 500} ${z}px "Alegreya Sans", sans-serif`;
    };
    // labels: never on top of each other, newest first
    let edge = pen - 11;
    x.textAlign = 'center';
    x.textBaseline = 'alphabetic';
    for (const j of [...vis].reverse()) {
      let p = X(j.at);
      F(16);
      const top = j.ok ? 'let in' : j.gave ? 'gave up' : j.status ? `closed` : 'no answer',
        wide = x.measureText(top).width + 12,
        tm = time(j.at + 0);
      F(14, false);
      const need = Math.max(wide, small ? 0 : x.measureText(tm).width + 12);
      if (p > pen - 2 || p + need / 2 < 0) continue;
      if (edge === pen - 11) p = Math.min(p, edge - need / 2);
      if (p + need / 2 > edge) continue;
      edge = p - need / 2;
      F(16);
      x.fillStyle = j.ok ? GREEN : RED;
      x.fillText(top, p, 17);
      if (!small || H > 80) {
        F(14, false);
        x.fillStyle = INK;
        x.fillText(tm, p, H - 8);
      }
    }
    if (this.next) {
      const p = Math.min(X(this.next.at), W - (small ? 34 : 46)),
        r = 7;
      if (p > pen + 4) {
        x.strokeStyle = RED;
        x.lineWidth = 2;
        x.beginPath();
        x.arc(p, mid, r, 0, 7);
        x.stroke();
        F(16);
        x.fillStyle = INK;
        const t = 'next';
        if (p - 22 > pen + 8) x.fillText(t, p, mid - 14);
      }
    }
    // the pen
    x.fillStyle = RED;
    x.fillRect(pen - 1.5, 0, 3, H);
    x.beginPath();
    x.moveTo(pen - 9, 0);
    x.lineTo(pen + 9, 0);
    x.lineTo(pen, 11);
    x.fill();
  }
}
