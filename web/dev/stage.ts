import { Stage, type Caller } from '../src/stage/stage';
await document.fonts.load('40px "Protest Strike"');
await document.fonts.load('800 40px "Alegreya Sans"');
const q = new URLSearchParams(location.search),
  st = new Stage(document.getElementById('c') as HTMLCanvasElement, { calm: false }),
  ph = Number(q.get('ph') ?? 150);
document.getElementById('p')!.style.height = ph + 'px';
st.canvas.style.height = innerHeight - ph + 'px';
st.resize(innerWidth, innerHeight - ph, Number(q.get('clear') ?? 0));
const items = [
    'Rice, 5 kg',
    'Eggs, one tray',
    'Umbrella',
    'Calamansi, 1 kg',
    'Pan de sal, 20 pieces',
    'Coffee, 3-in-1, 10 sachets',
    'Dried mangoes',
    'Laundry soap, 6 bars',
  ],
  off = Number(q.get('off') ?? 0);
const mk = (i: number, tries = 0): Caller => ({
  id: 'm' + i,
  seq: i + off,
  number: String(1042 + i * 7),
  item: items[(i + off) % 8]!,
  tries,
  first: i === 0,
  nextTryAt: Date.now() + 60000,
});
const n = Number(q.get('n') ?? 3),
  line = Array.from({ length: n }, (_, i) => mk(i, 1));
st.show({ open: false, line, delivered: [], gaveUp: new Set() }, true);
st.start();
const w = window as unknown as { go: (s: string) => void };
w.go = (s) => {
  if (s === 'knock') {
    st.show({
      open: false,
      line: line.map((c, i) => (i ? c : { ...c, tries: 2 })),
      delivered: [],
      gaveUp: new Set(),
    });
  }
  if (s === 'giveup')
    st.show({
      open: false,
      line: line.slice(1).map((c, i) => (i ? { ...c, first: false } : { ...c, first: true, tries: 1 })),
      delivered: [],
      gaveUp: new Set([line[0]!.id]),
    });
  if (s === 'open') st.show({ open: true, line: [], delivered: line, gaveUp: new Set() });
};
if (q.get('go')) setTimeout(() => w.go(q.get('go')!), 700);
