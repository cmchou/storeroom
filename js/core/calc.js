// 純計算：不碰畫面、不碰資料庫。以後改成手機 App 可以原封不動搬過去。
import { PLACE_IDS, leftIn } from './places.js';

/** 可以選的計量單位。base＝換算後的基準單位，factor＝1 單位等於幾個基準單位，per＝習慣用「每幾個」來比價 */
export const UNITS = {
  抽: { base: '抽', factor: 1, per: 100 },
  張: { base: '張', factor: 1, per: 100 },
  ml: { base: 'ml', factor: 1, per: 100 },
  L: { base: 'ml', factor: 1000, per: 100 },
  g: { base: 'g', factor: 1, per: 100 },
  kg: { base: 'g', factor: 1000, per: 100 },
  片: { base: '片', factor: 1, per: 1 },
  顆: { base: '顆', factor: 1, per: 1 },
  錠: { base: '錠', factor: 1, per: 1 },
  個: { base: '個', factor: 1, per: 1 },
  條: { base: '條', factor: 1, per: 1 },
  捲: { base: '捲', factor: 1, per: 1 },
  份: { base: '份', factor: 1, per: 1 },
  公尺: { base: '公尺', factor: 1, per: 1 },
};
export const STOCK_UNITS = ['串', '包', '瓶', '罐', '盒', '箱', '袋', '組', '桶', '條', '個'];
export const EXPIRY_SOON_DAYS = 30;

/* ---------- 日期（一律用當地日期字串 YYYY-MM-DD，避免時區差一天） ---------- */

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const dayNumber = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
export const showDate = (s) => (s ? s.replaceAll('-', '/') : '');

/** 過期狀態：none 沒填、expired 已過期、soon 30 天內、ok */
export function expiryState(expDate, today = localDate()) {
  if (!expDate) return { state: 'none', days: null };
  const days = daysBetween(today, expDate);
  if (days < 0) return { state: 'expired', days };
  if (days <= EXPIRY_SOON_DAYS) return { state: 'soon', days };
  return { state: 'ok', days };
}

/* ---------- 數字 ---------- */

/** 把使用者輸入轉成數字；接受全形數字與千分位逗號。空白或看不懂回傳 null */
export function parseNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').normalize('NFKC').replace(/[,\s]/g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export const fmt = (n, max = 2) => Number(n).toLocaleString('zh-TW', { maximumFractionDigits: max });
/** 金額：1 元以上最多兩位小數；不到 1 元保留三位有效數字，0.146 不會變成 0.15 */
export function fmtMoney(n) {
  if (n === 0) return '0';
  if (Math.abs(n) >= 1) return fmt(n, 2);
  return String(Number(n.toPrecision(3)));
}
export function fmtPct(ratio) {
  const p = Math.abs(ratio) * 100;
  return `${fmt(p, p < 10 ? 1 : 0)}%`;
}

/* ---------- 規格與單價 ---------- */

/** 規格文字：packs 為 1 顯示「1,500 ml」，其他顯示「100 抽 × 24 入」 */
export function specText(p) {
  if (!hasSpec(p)) return '';
  const one = `${fmt(p.size)} ${p.unit}`;
  return p.packs === 1 ? one : `${one} × ${fmt(p.packs)} 入`;
}
export const hasSpec = (p) => !!p && p.packs > 0 && p.size > 0 && !!UNITS[p.unit];
/** 一個庫存單位（一串、一瓶）總共有多少基準單位 */
export const totalContent = (p) => (hasSpec(p) ? p.packs * p.size * UNITS[p.unit].factor : null);

/** 單價。one＝每 1 基準單位多少錢；per＝比價用的每幾個；perPrice＝每 per 個多少錢 */
export function unitPrice(p) {
  const total = totalContent(p);
  if (!total || !(p.price > 0)) return null;
  const { base, per } = UNITS[p.unit];
  const one = p.price / total;
  return { one, base, per, perPrice: one * per };
}
export const perLabel = (u) => (u.per === 1 ? `每${u.base}` : `每 ${u.per} ${u.base}`);

/** 依購買日排序（同一天依建立時間） */
export const byDate = (a, b) =>
  a.buyDate < b.buyDate ? -1 : a.buyDate > b.buyDate ? 1 : (a.createdAt || 0) - (b.createdAt || 0);

/** 這筆之前、最近一次有價錢的購買 */
export function previousPurchase(purchases, current) {
  const list = purchases.filter((p) => p.id !== current.id && p.price > 0 && byDate(p, current) < 0).sort(byDate);
  return list.at(-1) || null;
}

/**
 * 比較兩次購買，找出「其實變貴」的情況。
 * dir: up 變貴／down 變便宜／same 一樣／na 不能比（缺資料或計量單位不同）
 * shrink: 內容變少、而且單價變貴
 */
export function compare(prev, cur, stockUnit = '個') {
  const a = unitPrice(prev || {});
  const b = unitPrice(cur || {});
  if (!a || !b) return { dir: 'na', pct: null, shrink: false, text: '' };
  if (a.base !== b.base) {
    return { dir: 'na', pct: null, shrink: false, text: `上次用「${a.base}」、這次用「${b.base}」計量，不能直接比` };
  }
  const pct = b.one / a.one - 1;
  const content = totalContent(cur) / totalContent(prev) - 1;
  const price = cur.price / prev.price - 1;
  const flat = (r) => Math.abs(r) < 0.0005;
  const dir = flat(pct) ? 'same' : pct > 0 ? 'up' : 'down';
  const shrink = dir === 'up' && content < 0 && !flat(content);

  const why = [];
  if (flat(content)) why.push('規格一樣');
  else {
    const bits = [];
    if (prev.unit === cur.unit && prev.size !== cur.size) {
      bits.push(`每${cur.packs === 1 ? stockUnit : '入'} ${fmt(prev.size)} → ${fmt(cur.size)} ${cur.unit}`);
    }
    if (prev.packs !== cur.packs) bits.push(`${fmt(prev.packs)} → ${fmt(cur.packs)} 入`);
    const detail = bits.length ? `（${bits.join('、')}）` : '';
    why.push(`內容${content < 0 ? '少' : '多'}了 ${fmtPct(content)}${detail}`);
  }
  why.push(flat(price) ? '價錢沒變' : `價錢 ${fmtMoney(prev.price)} → ${fmtMoney(cur.price)} 元`);

  const head = dir === 'same' ? `每${b.base}單價和上次一樣` : `每${b.base}比上次${dir === 'up' ? '貴' : '便宜'} ${fmtPct(pct)}`;
  return { dir, pct, shrink, text: `${head}：${why.join('，')}` };
}

/**
 * 價格統計。只拿跟最近一次同一種計量單位的紀錄來算（抽和張不能混著平均）。
 * average 是加權平均：總花費 ÷ 總內容量，買越多的那次影響越大。
 */
export function priceStats(purchases) {
  const priced = purchases.filter((p) => unitPrice(p)).sort(byDate);
  if (!priced.length) return null;
  const latest = priced.at(-1);
  const { base, per } = unitPrice(latest);
  const rows = priced.filter((p) => unitPrice(p).base === base);
  let spent = 0;
  let content = 0;
  for (const p of rows) {
    spent += p.price * p.qty;
    content += totalContent(p) * p.qty;
  }
  const average = spent / content;
  const lowest = rows.reduce((m, p) => (unitPrice(p).one < unitPrice(m).one ? p : m));
  return { rows, latest, previous: rows.at(-2) || null, base, per, average, lowest, skipped: priced.length - rows.length };
}

/* ---------- 庫存 ---------- */

/** 先用哪一批：過期日近的先、沒填過期日的最後；一樣就先買的先用 */
export const byUseFirst = (a, b) => {
  if (a.expDate !== b.expDate) {
    if (!a.expDate) return 1;
    if (!b.expDate) return -1;
    return a.expDate < b.expDate ? -1 : 1;
  }
  return byDate(a, b);
};

/**
 * 還有剩的每一批：{ purchase, place, left }，先用的排前面。place 不填就是兩個儲藏室都算。
 * 兩支手機都離線、各拿走同一批的最後一串時，同步後會變成 -1；
 * 多拿的那一串其實是從同一個儲藏室的下一批拿的，所以把負數往後面的批次扣，總數才會對。
 */
export function batches(purchases, place = null) {
  const sorted = [...purchases].sort(byUseFirst);
  const live = (where) => {
    let debt = purchases.reduce((s, p) => s + Math.max(0, -leftIn(p, where)), 0);
    return sorted.map((purchase) => {
      const have = Math.max(0, leftIn(purchase, where));
      const take = Math.min(debt, have);
      debt -= take;
      return { purchase, place: where, left: have - take };
    });
  };
  return (place ? [place] : PLACE_IDS).flatMap(live).filter((b) => b.left > 0).sort((a, b) => byUseFirst(a.purchase, b.purchase));
}
export const stockOf = (purchases, place = null) => batches(purchases, place).reduce((s, b) => s + b.left, 0);
export const nextBatch = (purchases, place = null) => batches(purchases, place)[0] || null;
