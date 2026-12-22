// Knuckles on sheet steel, made on the spot: a short click, then a few clashing tones that die fast.
let ctx: AudioContext | null = null,
  on = false,
  noise: AudioBuffer | null = null;
export const soundOn = () => on;
export async function setSound(v: boolean) {
  on = v;
  if (!v) return;
  ctx ??= new AudioContext();
  await ctx.resume();
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.06, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
}
function tone(f: number, g: number, len: number, type: OscillatorType = 'sine', to = f) {
  const c = ctx!,
    o = c.createOscillator(),
    a = c.createGain(),
    t = c.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  a.gain.setValueAtTime(g, t);
  a.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(a).connect(c.destination);
  o.start(t);
  o.stop(t + len);
}
export function knock(force: number) {
  if (!on || !ctx || document.hidden) return;
  const c = ctx,
    s = c.createBufferSource(),
    b = c.createBiquadFilter(),
    g = c.createGain();
  s.buffer = noise;
  b.type = 'bandpass';
  b.frequency.value = 1500;
  b.Q.value = 0.7;
  g.gain.value = 0.5 * force;
  s.connect(b).connect(g).connect(c.destination);
  s.start();
  const k = 0.94 + Math.random() * 0.1;
  tone(178 * k, 0.3 * force, 0.28);
  tone(431 * k, 0.12 * force, 0.22);
  tone(1013 * k, 0.05 * force, 0.3);
  tone(1687 * k, 0.03 * force, 0.36);
}
export function thud() {
  if (!on || !ctx || document.hidden) return;
  tone(150, 0.4, 0.16, 'sine', 60);
}
export function creak() {
  if (!on || !ctx || document.hidden) return;
  tone(320, 0.05, 0.7, 'sawtooth', 540);
  tone(96, 0.16, 0.5, 'sine', 70);
}
