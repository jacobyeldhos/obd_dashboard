// One-series line chart with hover readout. Points are { x, y }; a missing y leaves a gap.
import { h, svg } from './dom.js';

const PAD = { left: 44, right: 14, top: 14, bottom: 24 };

function ticks(min, max, count) {
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const values = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) values.push(Number(v.toFixed(6)));
  return values;
}

export function lineChart({ points, label, format, formatX, limits = [], width: WIDTH = innerWidth < 700 ? 340 : 480, height = 170, minSpan = 1, dots = false }) {
  const drawn = points.filter((p) => p.y !== undefined);
  if (drawn.length < 2) return h('p', { class: 'muted chart-empty' }, 'Not enough readings to draw yet.');
  const ys = drawn.map((p) => p.y);
  let low = Math.min(...ys);
  let high = Math.max(...ys);
  // A limit is drawn only when the data gets near it, so that a flat line is not squashed.
  const reach = Math.max(high - low, minSpan);
  const shown = limits.filter(({ value }) => value >= low - reach && value <= high + reach);
  for (const { value } of shown) { low = Math.min(low, value); high = Math.max(high, value); }
  const extra = Math.max((minSpan - (high - low)) / 2, (high - low) * 0.08);
  low -= extra; high += extra;
  if (Math.min(...ys) >= 0) low = Math.max(0, low);

  const x0 = points[0].x;
  const x1 = points.at(-1).x === x0 ? x0 + 1 : points.at(-1).x;
  const bottom = height - PAD.bottom;
  const sx = (x) => PAD.left + ((x - x0) / (x1 - x0)) * (WIDTH - PAD.left - PAD.right);
  const sy = (y) => bottom - ((y - low) / (high - low)) * (bottom - PAD.top);

  let path = '';
  let pen = 'M';
  for (const p of points) {
    if (p.y === undefined) { pen = 'M'; continue; }
    path += `${pen}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`;
    pen = 'L';
  }

  const hair = svg('line', { class: 'hair', y1: PAD.top, y2: bottom, visibility: 'hidden' });
  const dot = svg('circle', { class: 'dot', r: 4, visibility: 'hidden' });
  const end = drawn.at(-1);
  const plot = svg('svg', { viewBox: `0 0 ${WIDTH} ${height}`, class: 'chart', role: 'img', tabindex: '0',
    'aria-label': `${label}: from ${format(Math.min(...ys))} to ${format(Math.max(...ys))}, last ${format(end.y)}` },
  ticks(low, high, 4).map((v) => [
    svg('line', { class: 'rule', x1: PAD.left, x2: WIDTH - PAD.right, y1: sy(v), y2: sy(v) }),
    svg('text', { class: 'tick', x: PAD.left - 6, y: sy(v) + 4, 'text-anchor': 'end' }, String(v)),
  ]),
  svg('line', { class: 'axis', x1: PAD.left, x2: WIDTH - PAD.right, y1: bottom, y2: bottom }),
  svg('text', { class: 'tick', x: PAD.left, y: height - 6 }, formatX(x0)),
  svg('text', { class: 'tick', x: WIDTH - PAD.right, y: height - 6, 'text-anchor': 'end' }, formatX(x1)),
  shown.map(({ value, label: name }) => [
    svg('line', { class: 'limit', x1: PAD.left, x2: WIDTH - PAD.right, y1: sy(value), y2: sy(value) }),
    svg('text', { class: 'tick', x: WIDTH - PAD.right, y: sy(value) - 5, 'text-anchor': 'end' }, `${name} ${value}`),
  ]),
  svg('path', { class: 'line', d: path }),
  dots ? drawn.map((p) => svg('circle', { class: 'dot', r: 4, cx: sx(p.x), cy: sy(p.y) }))
    : svg('circle', { class: 'dot', r: 4, cx: sx(end.x), cy: sy(end.y) }),
  hair, dot);

  const tip = h('div', { class: 'tip', hidden: true });
  const box = h('div', { class: 'chart-box' }, plot, tip);
  let index = drawn.length - 1;
  const show = (i) => {
    index = Math.max(0, Math.min(drawn.length - 1, i));
    const p = drawn[index];
    for (const [name, value] of [['x1', sx(p.x)], ['x2', sx(p.x)], ['visibility', 'visible']]) hair.setAttribute(name, value);
    for (const [name, value] of [['cx', sx(p.x)], ['cy', sy(p.y)], ['visibility', 'visible']]) dot.setAttribute(name, value);
    tip.replaceChildren(h('strong', {}, format(p.y)), h('span', {}, formatX(p.x)));
    tip.hidden = false;
    const share = sx(p.x) / WIDTH;
    tip.style.left = `${share * 100}%`;
    tip.style.transform = `translateX(${share > 0.7 ? '-105%' : '5%'})`;
  };
  const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  plot.addEventListener('pointermove', (event) => {
    const area = plot.getBoundingClientRect();
    const at = ((event.clientX - area.left) / area.width) * WIDTH;
    let best = 0;
    drawn.forEach((p, i) => { if (Math.abs(sx(p.x) - at) < Math.abs(sx(drawn[best].x) - at)) best = i; });
    show(best);
  });
  plot.addEventListener('pointerleave', hide);
  plot.addEventListener('focus', () => show(index));
  plot.addEventListener('blur', hide);
  plot.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step) { event.preventDefault(); show(index + step); }
  });
  return box;
}
