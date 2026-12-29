import { h } from './dom.js';
import { expiryState, showDate, unitPrice, perLabel, fmtMoney } from '../core/calc.js';

export function expiryBadge(expDate) {
  const { state, days } = expiryState(expDate);
  if (state === 'none') return null;
  if (state === 'expired') return h('span', { class: 'badge bad' }, `已過期 ${-days} 天`);
  if (state === 'soon') return h('span', { class: 'badge warn' }, days === 0 ? '今天到期' : `剩 ${days} 天到期`);
  return h('span', { class: 'quiet' }, `${showDate(expDate)} 到期`);
}

/** 「每 100 抽 14.58 元」，per 不是 1 的時候再補一行「每抽 0.146 元」 */
export function unitPriceText(p) {
  const u = unitPrice(p);
  return u ? `${perLabel(u)} ${fmtMoney(u.perPrice)} 元` : '';
}
export function perOneText(p) {
  const u = unitPrice(p);
  return u && u.per !== 1 ? `每${u.base} ${fmtMoney(u.one)} 元` : '';
}

/** 變貴／變便宜：圖示＋文字＋顏色，不只靠顏色 */
export function changeNote(cmp, { long = false } = {}) {
  if (!cmp?.text) return null;
  const cls = { up: 'bad', down: 'good', same: '', na: '' }[cmp.dir];
  const mark = { up: '▲', down: '▼', same: '＝', na: '' }[cmp.dir];
  return h('p', { class: `change ${cls} ${long ? 'long' : ''}` }, mark && h('span', { 'aria-hidden': 'true' }, mark), h('span', {}, cmp.shrink ? h('strong', {}, '變相漲價 ') : null, cmp.text));
}
