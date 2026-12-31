import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../js/core/calc.js';
import { PLACES, categoryOf, guessCategory } from '../js/core/places.js';
import { normalizeBarcode, checkDigitOk, barcodeProblem } from '../js/core/barcode.js';
import { toBackup, fromBackup, toCsv } from '../js/core/backup.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const buy = (o) => ({ id: Math.random().toString(36), productId: 'p', qty: 1, remaining: 1, packs: 24, size: 100, unit: '抽', price: 350, buyDate: '2026-11-01', expDate: null, createdAt: 0, ...o });

test('單價：衛生紙 350 元、24 包、每包 100 抽', () => {
  const u = c.unitPrice(buy());
  near(u.one, 350 / 2400);
  near(u.perPrice, 14.583333333333334, 1e-9);
  assert.equal(c.perLabel(u), '每 100 抽');
  assert.equal(c.fmtMoney(u.one), '0.146');
  assert.equal(c.fmtMoney(u.perPrice), '14.58');
});
test('單價：洗髮精 1500 ml 和 1.5 L 一樣', () => {
  near(c.unitPrice(buy({ packs: 1, size: 1500, unit: 'ml', price: 300 })).one, 0.2);
  near(c.unitPrice(buy({ packs: 1, size: 1.5, unit: 'L', price: 300 })).one, 0.2);
});
test('單價：缺價錢或規格就不算', () => {
  assert.equal(c.unitPrice(buy({ price: null })), null);
  assert.equal(c.unitPrice(buy({ size: 0 })), null);
});
test('縮水：價錢沒變、110 抽變 100 抽，每抽貴 10%', () => {
  const r = c.compare(buy({ size: 110 }), buy({ size: 100 }), '串');
  near(r.pct, 0.1, 1e-9);
  assert.equal(r.shrink, true);
  assert.equal(r.text, '每抽比上次貴 10%：內容少了 9.1%（每入 110 → 100 抽），價錢沒變');
});
test('單純漲價 350 → 370', () => {
  const r = c.compare(buy(), buy({ price: 370 }), '串');
  near(r.pct, 370 / 350 - 1);
  assert.equal(r.shrink, false);
  assert.equal(r.text, '每抽比上次貴 5.7%：規格一樣，價錢 350 → 370 元');
});
test('內容變少但單價更便宜，不算縮水', () => {
  const r = c.compare(buy({ size: 110, price: 440 }), buy({ size: 100, price: 300 }), '串');
  assert.equal(r.dir, 'down');
  assert.equal(r.shrink, false);
});
test('入數改變、單位換算後比較、不同單位不能比', () => {
  assert.match(c.compare(buy({ packs: 30 }), buy({ packs: 24 }), '串').text, /30 → 24 入/);
  assert.equal(c.compare(buy({ packs: 1, size: 1500, unit: 'ml' }), buy({ packs: 1, size: 1.5, unit: 'L' })).dir, 'same');
  assert.equal(c.compare(buy(), buy({ unit: '張' })).dir, 'na');
});
test('平均單價是加權平均，且只用同一種單位', () => {
  const s = c.priceStats([
    buy({ qty: 3, price: 300, buyDate: '2026-01-01' }),
    buy({ qty: 1, price: 400, buyDate: '2026-02-01' }),
    buy({ unit: '張', price: 999, buyDate: '2025-01-01' }),
  ]);
  near(s.average, (300 * 3 + 400) / (2400 * 4));
  assert.equal(s.skipped, 1);
  assert.equal(s.latest.price, 400);
  assert.equal(s.lowest.price, 300);
});
test('先用過期日近的，沒填過期日的最後', () => {
  const list = [buy({ id: 'none' }), buy({ id: 'late', expDate: '2028-01-01' }), buy({ id: 'soon', expDate: '2027-01-01' })];
  assert.deepEqual(c.batches(list).map((b) => b.purchase.id), ['soon', 'late', 'none']);
});
test('兩支手機離線各拿走最後一串：負數由下一批吸收，總數正確', () => {
  const list = [buy({ id: 'a', remaining: -1, expDate: '2027-01-01' }), buy({ id: 'b', remaining: 3, expDate: '2028-01-01' })];
  assert.equal(c.stockOf(list), 2);
  assert.equal(c.nextBatch(list).purchase.id, 'b');
  assert.equal(c.nextBatch(list).left, 2);
  assert.equal(c.stockOf([buy({ remaining: -1 })]), 0);
});
test('兩個儲藏室分開算；沒分過的舊紀錄都在樓下', () => {
  const list = [buy({ id: 'old', remaining: 2 }), buy({ id: 'both', remaining: 1, remainingHome: 3, expDate: '2027-05-01' })];
  assert.equal(c.stockOf(list, 'down'), 3);
  assert.equal(c.stockOf(list, 'home'), 3);
  assert.equal(c.stockOf(list), 6);
  assert.deepEqual(c.batches(list).map((b) => `${b.purchase.id}/${b.place}/${b.left}`), ['both/down/1', 'both/home/3', 'old/down/2']);
  assert.equal(c.nextBatch([buy({ remaining: 2 })], 'home'), null);
});
test('離線多拿的負數只從同一個儲藏室扣，兩邊加起來等於總數', () => {
  const list = [buy({ id: 'a', remaining: -1, remainingHome: 2, expDate: '2027-01-01' }), buy({ id: 'b', remaining: 3, remainingHome: 0 })];
  assert.equal(c.stockOf(list, 'down'), 2);
  assert.equal(c.stockOf(list, 'home'), 2);
  assert.equal(c.stockOf(list), 4);
});
test('分類：選過的優先，沒選過用名稱猜，猜不到算其他', () => {
  assert.equal(PLACES.down.field, 'remaining');
  const g = { 舒潔衛生紙: 'supply', 多芬洗髮精: 'clean', 濕紙巾: 'clean', 垃圾袋: 'supply', 礦泉水: 'food', 漂白水: 'clean', 維他命C: 'health', 酒精: 'health', 'OK繃': 'health', 露營椅: '' };
  for (const [name, want] of Object.entries(g)) assert.equal(guessCategory(name), want, name);
  assert.equal(categoryOf({ name: '舒潔衛生紙', category: 'other' }), 'other');
  assert.equal(categoryOf({ name: '舒潔衛生紙' }), 'supply');
  assert.equal(categoryOf({ name: '露營椅', category: '亂填' }), 'other');
});
test('過期狀態', () => {
  const s = (d) => c.expiryState(d, '2026-12-29');
  assert.equal(s('2026-12-28').state, 'expired');
  assert.deepEqual(s('2026-12-29'), { state: 'soon', days: 0 });
  assert.equal(s('2027-01-28').state, 'soon');
  assert.equal(s('2027-01-29').state, 'ok');
  assert.equal(s(null).state, 'none');
});
test('數字輸入', () => {
  assert.equal(c.parseNumber('１，５００'), 1500);
  assert.equal(c.parseNumber('1.5'), 1.5);
  for (const bad of ['', 'abc', '-3', '1.2.3', null]) assert.equal(c.parseNumber(bad), null);
});
test('上一次購買依日期找，不是依輸入順序', () => {
  const list = [buy({ id: '1', buyDate: '2026-03-01' }), buy({ id: '2', buyDate: '2026-01-01' })];
  assert.equal(c.previousPurchase(list, { id: 'x', buyDate: '2026-02-01', createdAt: 9 }).id, '2');
});
test('條碼：UPC-A 和 EAN-13 視為同一個', () => {
  assert.equal(normalizeBarcode('036000291452'), '0036000291452');
  assert.equal(normalizeBarcode('0036000291452'), '0036000291452');
  assert.equal(barcodeProblem('4006381333931'), '');
  assert.match(barcodeProblem('4006381333932'), /對不上/);
});
test('備份可以原樣還原；壞檔會擋下', () => {
  const data = { products: [{ id: 'p', name: '衛生紙', stockUnit: '串', barcodes: ['0036000291452'] }], purchases: [buy({ barcode: '0036000291452' })] };
  assert.deepEqual(fromBackup(JSON.stringify(toBackup(data))), data);
  assert.throws(() => fromBackup('hello'), /JSON/);
  assert.throws(() => fromBackup('{"app":"x"}'), /備份檔/);
  assert.throws(() => fromBackup(JSON.stringify({ app: 'storeroom', version: 1, products: [], purchases: data.purchases })), /找不到/);
  const csv = toCsv({ products: [{ id: 'p', name: '=1+1', stockUnit: '串' }], purchases: data.purchases });
  assert.ok(csv.startsWith('\ufeff'));
  assert.match(csv, /'=1\+1/);
  assert.equal(csv.split('\r\n')[0].split(',').length, csv.split('\r\n')[1].split(',').length);
  assert.match(csv, /樓下剩下,家裡剩下/);
  assert.match(csv, /"=""0036000291452"""/);
});
