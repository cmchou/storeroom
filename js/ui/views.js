import { h, icon } from './dom.js';
import { lineChart } from './chart.js';
import { expiryBadge, unitPriceText, perOneText, changeNote } from './parts.js';
import { stockOf, batches, nextBatch, expiryState, priceStats, unitPrice, compare, specText, showDate, fmt, fmtMoney, fmtPct, perLabel, byDate, hasSpec, previousPurchase } from '../core/calc.js';

const of = (state, id) => state.purchases.filter((p) => p.productId === id);
const byName = (a, b) => a.name.localeCompare(b.name, 'zh-TW');
const rail = () => h('div', { class: 'rail', 'aria-hidden': 'true' });

/* ---------- 庫存 ---------- */

export function stockList(state, query, act) {
  const q = query.trim().toLowerCase();
  const rows = state.products
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.barcodes.some((c) => c.includes(q)))
    .map((product) => {
      const mine = of(state, product.id);
      const next = nextBatch(mine);
      const exp = batches(mine).find((b) => b.left > 0 && b.purchase.expDate)?.purchase.expDate || null;
      return { product, mine, next, exp, left: stockOf(mine), state: next ? expiryState(exp).state : 'out' };
    });
  if (!state.products.length) return emptyStock(state, act);
  if (!rows.length) return [h('p', { class: 'empty' }, `找不到「${query.trim()}」`)];

  const urgent = rows.filter((r) => r.state === 'expired' || r.state === 'soon').sort((a, b) => (a.exp < b.exp ? -1 : 1));
  const out = rows.filter((r) => r.state === 'out').sort((a, b) => byName(a.product, b.product));
  const rest = rows.filter((r) => !urgent.includes(r) && !out.includes(r)).sort((a, b) => byName(a.product, b.product));
  const shelf = (title, list) => list.length ? h('section', { class: 'shelf' }, h('h2', {}, title), h('ul', {}, list.map((r) => stockRow(r, state.canEdit, act))), rail()) : null;
  return [shelf('先用這些', urgent), shelf('架上', rest), shelf('用完了', out)];
}

function stockRow({ product, mine, exp, left }, canEdit, act) {
  const last = [...mine].sort(byDate).at(-1);
  return h('li', { class: `item ${left ? '' : 'out'}` },
    h('a', { href: `#/p/${product.id}`, class: 'item-main' },
      h('span', { class: 'qty' }, h('b', {}, String(left)), h('small', {}, product.stockUnit)),
      h('span', { class: 'item-text' },
        h('span', { class: 'item-name' }, product.name),
        h('span', { class: 'item-sub quiet' }, left ? expiryBadge(exp) : null, !(left && exp) && hasSpec(last) && h('span', {}, specText(last)), !left && last?.price > 0 && h('span', {}, `上次 ${fmtMoney(last.price)} 元`)))),
    canEdit && left > 0 && h('button', { class: 'btn take', type: 'button', 'aria-label': `取出 1 ${product.stockUnit} ${product.name}`, onclick: () => act.takeOut(product.id) }, '取出 1'));
}

export const loginFirst = () => [h('div', { class: 'empty' },
  h('p', { class: 'empty-title' }, '家人登入才看得到'),
  h('p', {}, '登入一次之後，這支手機就會記住，沒網路也能看。'),
  h('a', { class: 'btn', href: '#/settings' }, '去登入')), rail()];

function emptyStock(state, act) {
  return [h('div', { class: 'empty' },
    h('p', { class: 'empty-title' }, state.ready ? '架上還沒有東西' : '正在讀取…'),
    state.ready && h('p', {}, state.canEdit ? '東西搬進儲藏室的時候，按下面的「掃條碼」，填一次規格和價錢就會記住。' : '登記之後就會出現在這裡。'),
    state.ready && state.canEdit && h('button', { class: 'btn', type: 'button', onclick: act.addWithoutBarcode }, '沒有條碼，直接新增')), rail()];
}

/* ---------- 單價總覽 ---------- */

export function priceList(state) {
  const rows = state.products.map((product) => ({ product, stats: priceStats(of(state, product.id)) })).filter((r) => r.stats)
    .map((r) => ({ ...r, cmp: r.stats.previous ? compare(r.stats.previous, r.stats.latest, r.product.stockUnit) : null }))
    .sort((a, b) => (b.cmp?.pct ?? -Infinity) - (a.cmp?.pct ?? -Infinity) || byName(a.product, b.product));
  if (!rows.length) return [h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, '還沒有價格紀錄'), h('p', {}, '放東西進儲藏室時填上價錢和規格，這裡就會列出每樣東西的單價，漲最多的排前面。')), rail()];
  return [h('section', { class: 'shelf' }, h('h2', {}, '漲最多的在前面'), h('ul', {}, rows.map(({ product, stats, cmp }) => {
    const u = unitPrice(stats.latest);
    return h('li', { class: 'item' }, h('a', { href: `#/p/${product.id}`, class: 'item-main price-row' },
      h('span', { class: 'item-text' }, h('span', { class: 'item-name' }, product.name),
        h('span', { class: 'item-sub quiet' }, `平均 ${fmtMoney(stats.average * stats.per)} 元，買過 ${stats.rows.length} 次`),
        cmp?.shrink && h('span', { class: 'badge bad' }, '變相漲價')),
      h('span', { class: 'price-cell' }, h('b', {}, fmtMoney(u.perPrice)), h('small', {}, `元／${perLabel(u)}`),
        cmp && h('span', { class: `delta ${cmp.dir === 'up' ? 'bad' : cmp.dir === 'down' ? 'good' : ''}` }, cmp.dir === 'same' ? '＝ 沒變' : `${cmp.dir === 'up' ? '▲ 貴' : '▼ 便宜'} ${fmtPct(cmp.pct)}`))));
  })), rail())];
}

/* ---------- 商品頁 ---------- */

export function productPage(state, id, act) {
  const product = state.products.find((p) => p.id === id);
  if (!product) return [h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, state.ready ? '找不到這個商品' : '正在讀取…'), h('a', { class: 'btn', href: '#/' }, '回庫存'))];
  const mine = of(state, id);
  const left = stockOf(mine);
  const live = batches(mine).filter((b) => b.left > 0);
  const u = product.stockUnit;

  return [
    h('section', { class: 'hero' },
      h('div', { class: 'hero-qty' }, h('b', {}, String(left)), h('span', {}, `${u}在儲藏室`)),
      state.canEdit && h('div', { class: 'hero-actions' },
        h('button', { class: 'btn btn-big', type: 'button', disabled: !left, onclick: () => act.takeOut(id) }, `取出 1 ${u}`),
        h('button', { class: 'btn btn-go btn-big', type: 'button', onclick: () => act.buyAgain(product) }, '又買了')),
      live.length > 0 && h('ul', { class: 'batches' }, live.map(({ purchase: p, left: n }, i) => h('li', {},
        h('span', { class: 'batch-n' }, `${n} ${u}`),
        h('span', { class: 'batch-t' }, h('span', { class: 'quiet' }, `${showDate(p.buyDate)} 買`), p.expDate ? expiryBadge(p.expDate) : h('span', { class: 'quiet' }, '沒填過期日'), i === 0 && live.length > 1 && h('span', { class: 'badge' }, '先用這批')),
        state.canEdit && live.length > 1 && h('button', { class: 'btn btn-small', type: 'button', 'aria-label': `從 ${showDate(p.buyDate)} 買的這批取出 1 ${u}`, onclick: () => act.takeOut(id, p.id) }, '取出 1'))))),
    rail(),
    priceSection(product, mine),
    historySection(product, mine, state.canEdit, act),
    state.canEdit && h('div', { class: 'page-actions' },
      h('button', { class: 'btn', type: 'button', onclick: () => act.editProduct(product) }, '修改名稱、單位、條碼'),
      h('button', { class: 'btn btn-text-danger', type: 'button', onclick: () => act.deleteProduct(product) }, '刪除商品')),
  ];
}

function priceSection(product, mine) {
  const st = priceStats(mine);
  if (!st) return h('section', { class: 'panel' }, h('h2', {}, '價格'), h('p', { class: 'quiet' }, '還沒有填過價錢。'));
  const { latest, previous, rows, per, average, lowest, base, skipped } = st;
  const lu = unitPrice(latest);
  const cmp = previous ? compare(previous, latest, product.stockUnit) : null;
  const vsAvg = lu.one / average - 1;
  const stat = (label, value, note) => h('div', { class: 'stat' }, h('span', {}, label), h('b', {}, value), note && h('small', {}, note));
  return h('section', { class: 'panel' }, h('h2', {}, `單價（${perLabel(lu)}）`),
    h('div', { class: 'stats' },
      stat('最近一次', `${fmtMoney(lu.perPrice)} 元`, perOneText(latest)),
      stat('平均', `${fmtMoney(average * per)} 元`, rows.length > 1 ? (Math.abs(vsAvg) < 0.0005 ? '這次剛好是平均' : `這次比平均${vsAvg > 0 ? '貴' : '便宜'} ${fmtPct(vsAvg)}`) : '只有一次紀錄'),
      stat('最低', `${fmtMoney(unitPrice(lowest).perPrice)} 元`, showDate(lowest.buyDate))),
    changeNote(cmp, { long: true }),
    rows.length > 1
      ? [
        lineChart({ title: `${perLabel(lu)}多少錢`, format: (v) => fmtMoney(v), reference: { name: '平均', value: average * per }, points: rows.map((p) => ({ date: p.buyDate, value: unitPrice(p).perPrice, note: specText(p) })) }),
        lineChart({ title: `一${product.stockUnit}多少錢`, format: (v) => fmtMoney(v), points: rows.map((p) => ({ date: p.buyDate, value: p.price, note: specText(p) })) }),
      ]
      : h('p', { class: 'quiet' }, '再買一次，這裡就會畫出價格走勢。'),
    skipped > 0 && h('p', { class: 'quiet' }, `有 ${skipped} 筆用不同的計量單位（不是「${base}」），沒有算進平均和圖裡。`));
}

function historySection(product, mine, canEdit, act) {
  const list = [...mine].sort(byDate).reverse();
  if (!list.length) return null;
  return h('section', { class: 'panel' }, h('h2', {}, '購買紀錄'),
    h('ul', { class: 'history' }, list.map((p) => {
      const prev = previousPurchase(mine, p);
      const cmp = prev && p.price > 0 ? compare(prev, p, product.stockUnit) : null;
      const body = [
        h('span', { class: 'h-top' }, h('b', {}, showDate(p.buyDate)), h('span', {}, `${fmt(p.qty)} ${product.stockUnit}`), h('span', { class: 'h-price' }, p.price > 0 ? `一${product.stockUnit} ${fmtMoney(p.price)} 元` : '沒填價錢')),
        h('span', { class: 'h-sub quiet' }, h('span', {}, specText(p)), h('span', {}, unitPriceText(p)), p.expDate && h('span', {}, `${showDate(p.expDate)} 到期`)),
        cmp && cmp.dir !== 'same' && changeNote(cmp),
      ];
      return h('li', {}, canEdit ? h('button', { type: 'button', class: 'history-row', 'aria-label': `修改 ${showDate(p.buyDate)} 的紀錄`, onclick: () => act.editPurchase(product, p) }, h('span', { class: 'h-body' }, body), icon('chevron')) : h('div', { class: 'history-row' }, h('span', { class: 'h-body' }, body)));
    })));
}
