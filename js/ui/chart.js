// 單一數列折線圖：每個點是一次購買。滑過或用方向鍵可以看每一點；完整數字在下面的購買紀錄表。
import { h, s } from './dom.js';
import { showDate, daysBetween } from '../core/calc.js';

function niceTicks(min, max, count = 4) {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw);
  const out = [];
  for (let i = Math.floor(min / step); i * step <= max + step * 0.999; i++) out.push(Number((i * step).toPrecision(10)));
  return out;
}

/** points: [{ date, value, note }]，依日期排好。reference: { value, name } 畫成虛線 */
export function lineChart({ title, points, format, reference }) {
  const box = h('div', { class: 'chart-plot' });
  const tip = h('div', { class: 'chart-tip', role: 'status' });
  const wrap = h('figure', { class: 'chart' }, h('figcaption', {}, title), box);

  const draw = (W) => {
    const H = 200;
    const vals = points.map((p) => p.value).concat(reference ? [reference.value] : []);
    const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
    const lo = ticks[0];
    const hi = ticks.at(-1);
    const labelW = Math.max(...ticks.map((t) => format(t).length)) * 7.2 + 10;
    const m = { t: 28, r: 18, b: 26, l: labelW };
    const span = daysBetween(points[0].date, points.at(-1).date) || 1;
    const same = points[0].date === points.at(-1).date;
    const x = (i) => (same ? m.l + ((W - m.l - m.r) * (i + 0.5)) / points.length : m.l + ((W - m.l - m.r) * daysBetween(points[0].date, points[i].date)) / span);
    const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - lo) / (hi - lo));

    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, tabindex: '0', role: 'img', 'aria-label': `${title}，共 ${points.length} 次購買，最近一次 ${format(points.at(-1).value)}。用左右鍵看每一次` });
    for (const t of ticks) {
      svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: 'grid' }), s('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, format(t)));
    }
    svg.append(s('text', { x: m.l, y: H - 6, class: 'tick' }, showDate(points[0].date)));
    if (!same) svg.append(s('text', { x: W - m.r, y: H - 6, 'text-anchor': 'end', class: 'tick' }, showDate(points.at(-1).date)));

    const lastY = y(points.at(-1).value);
    if (reference) {
      const ry = y(reference.value);
      // 平均的標籤放左邊，避開右邊最後一點的數字；離第一個點太近時改放線的下面
      const below = Math.abs(y(points[0].value) - (ry - 8)) < 14;
      svg.append(s('line', { x1: m.l, x2: W - m.r, y1: ry, y2: ry, class: 'ref' }), s('text', { x: m.l + 10, y: below ? ry + 15 : ry - 6, class: 'ref-label' }, `${reference.name} ${format(reference.value)}`));
    }
    svg.append(s('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(''), class: 'line' }));
    points.forEach((p, i) => svg.append(s('circle', { cx: x(i), cy: y(p.value), r: 4.5, class: 'dot' })));
    svg.append(s('text', { x: x(points.length - 1) + 4, y: lastY - 11, 'text-anchor': 'end', class: 'end-label' }, format(points.at(-1).value)));

    const cross = s('line', { y1: m.t, y2: H - m.b, class: 'cross', visibility: 'hidden' });
    const halo = s('circle', { r: 7, class: 'halo', visibility: 'hidden' });
    svg.append(cross, halo);
    let cur = points.length - 1;
    const show = (i) => {
      cur = i;
      const px = x(i);
      cross.setAttribute('x1', px);
      cross.setAttribute('x2', px);
      halo.setAttribute('cx', px);
      halo.setAttribute('cy', y(points[i].value));
      for (const el of [cross, halo]) el.setAttribute('visibility', 'visible');
      tip.replaceChildren(h('strong', {}, format(points[i].value)), h('span', {}, showDate(points[i].date)), points[i].note ? h('span', {}, points[i].note) : '');
      tip.classList.add('show');
      const tw = tip.offsetWidth;
      tip.style.left = `${Math.max(0, Math.min(W - tw, px - tw / 2))}px`;
      tip.style.top = `${y(points[i].value) > 90 ? 0 : H - m.b - tip.offsetHeight}px`;
    };
    const hide = () => {
      for (const el of [cross, halo]) el.setAttribute('visibility', 'hidden');
      tip.classList.remove('show');
    };
    const nearest = (e) => {
      const px = ((e.clientX - svg.getBoundingClientRect().left) / svg.getBoundingClientRect().width) * W;
      let best = 0;
      points.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
      show(best);
    };
    svg.addEventListener('pointermove', nearest);
    svg.addEventListener('pointerdown', nearest);
    svg.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide());
    svg.addEventListener('focus', () => svg.matches(':focus-visible') && show(cur));
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!d) return;
      e.preventDefault();
      show(Math.max(0, Math.min(points.length - 1, cur + d)));
    });
    box.replaceChildren(svg, tip);
  };

  let width = 0;
  new ResizeObserver(([e]) => {
    const w = Math.floor(e.contentRect.width);
    if (w && w !== width) draw((width = w));
  }).observe(box);
  return wrap;
}
