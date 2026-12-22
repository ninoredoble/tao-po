import { Book } from './book';
import { $, h } from './dom';
import { Practice } from './practice';
import { Yours } from './yours';

const book = new Book($('books'), true);
let opened = false;
const practice = new Practice((s, k) => {
  book.set(s, k);
  if (!opened && s.messages.some((m) => m.tries.length > 1)) {
    opened = true;
    const m = s.messages.find((x) => x.tries.length > 1);
    if (m) book.open(m.id);
  }
});

const FACTS: [string, string, string][] = [
  [
    'saved',
    'It is written down first',
    'Tao Po saves an order in its database, and only then says yes to the sender. If it cannot save it, the sender is told right away.',
  ],
  [
    'line',
    'First come, first in',
    'Orders go in the way they came. While the gate is closed, only the first one knocks. The rest wait behind it.',
  ],
  [
    'twice',
    'An order can come twice',
    'Say your app takes an order, but the connection drops before its yes arrives. Tao Po cannot tell, so it knocks again. Every order keeps one ID, so your app can spot the repeat and skip it.',
  ],
  [
    'stop',
    'In the end, it stops',
    'This practice shop gets 12 knocks in about 4 minutes. Your own app gets 10 over a little more than 3 days. After that the order is kept, and you can put it back in line.',
  ],
];
$('facts').append(
  ...FACTS.map(([k, t, d]) =>
    h(
      'article',
      { className: k },
      h('img', {
        src: new URL(`./art/${k}.webp`, import.meta.url).href,
        alt: '',
        width: 640,
        height: 480,
        loading: 'lazy',
        decoding: 'async',
      }),
      h('div', null, h('h3', null, t), h('p', null, d)),
    ),
  ),
  h(
    'p.crash',
    null,
    h('strong', null, 'What if Tao Po itself goes down? '),
    'In one test its server was killed 15 times without warning while orders were being sent. It had said yes to 107 orders. All 107 arrived, in order, with one repeat that the shop ignored.',
  ),
);
new Yours($('own'));

// The show is the heavy part, so the page is readable and working before it starts.
const scene = $('scene'),
  top = $('top'),
  canvas = $<HTMLCanvasElement>('stage'),
  intro = $('intro'),
  calm = matchMedia('(prefers-reduced-motion: reduce)');
(async () => {
  try {
    const [{ Stage }] = await Promise.all([
      import('./stage/stage'),
      document.fonts.load('40px "Protest Strike"'),
      document.fonts.load('800 40px "Alegreya Sans"'),
    ]);
    const stage = new Stage(canvas, { calm: calm.matches }),
      fit = () => {
        const r = scene.getBoundingClientRect(),
          i = intro.getBoundingClientRect();
        stage.resize(
          Math.round(r.width),
          Math.round(r.height),
          i.left < r.right && i.top < r.bottom ? i.bottom - r.top : 0,
        );
      };
    calm.addEventListener('change', () => {
      stage.calm = calm.matches;
    });
    new ResizeObserver(fit).observe(scene);
    fit();
    practice.attach(stage);
    stage.start();
    top.classList.add('playing');
  } catch (e) {
    console.warn('No 3D here, so the page shows a still picture.', e);
    top.classList.add('still');
    practice.still();
  }
})();
