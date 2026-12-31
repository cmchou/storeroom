// 「放進儲藏室」表單：新商品、又買了一次、修改以前的紀錄，都用這一張。
import { h, openSheet, confirmBox } from './dom.js';
import { changeNote, unitPriceText, perOneText } from './parts.js';
import { UNITS, STOCK_UNITS, localDate, parseNumber, compare, previousPurchase, stockOf, specText, fmt, fmtMoney, totalContent, byDate, showDate, hasSpec } from '../core/calc.js';
import { PLACES, PLACE_IDS, CATEGORIES, guessCategory, categoryOf, leftIn } from '../core/places.js';
import { setDoc, removeDoc, newId } from '../store/ops.js';
import { placePicker, lastPlace, rememberPlace } from './place.js';

let seq = 0;
function field(label, control, { hint, cls = '' } = {}) {
  const id = control.id || (control.id = `f${++seq}`);
  const err = h('p', { class: 'field-error', id: `${id}-e`, role: 'alert' });
  control.setAttribute('aria-describedby', err.id);
  const el = h('div', { class: `field ${cls}` }, h('label', { for: id }, label), control, hint && h('p', { class: 'hint' }, hint), err);
  el.setError = (t) => {
    err.textContent = t || '';
    control.toggleAttribute('aria-invalid', !!t);
    if (t) control.setAttribute('aria-invalid', 'true');
  };
  el.control = control;
  // 開始改就先把紅字收起來，按儲存時再檢查一次
  el.addEventListener('input', () => err.textContent && el.setError(''));
  return el;
}
const select = (options, value) => h('select', {}, options.map((o) => h('option', { value: o, selected: o === value }, o)));
const categorySelect = (value) => h('select', {}, Object.entries(CATEGORIES).map(([id, c]) => h('option', { value: id, selected: id === value }, c.name)));
const num = (value, mode = 'decimal') => h('input', { type: 'text', inputmode: mode, autocomplete: 'off', value: value == null ? '' : String(value) });

/**
 * @param o.store
 * @param o.product  已經有的商品；沒有就是新商品
 * @param o.barcode  這次掃到的條碼
 * @param o.purchase 要修改的那一筆；沒有就是新增
 * @param o.onTakeOut 掃到已經有庫存的商品時，可以改成取出
 * @param o.place 先選好哪個儲藏室；沒給就用上次的
 * 回傳 { saved, place, again } 或 null
 */
export function purchaseForm({ store, product = null, barcode = '', purchase = null, onTakeOut = null, place = null }) {
  return new Promise((resolve) => {
    let result = null;
    const state = store.getState();
    const isNew = !product;
    const mine = product ? state.purchases.filter((p) => p.productId === product.id) : [];
    const last = [...mine].sort(byDate).at(-1) || null;
    const lastPriced = [...mine].filter((p) => p.price > 0).sort(byDate).at(-1) || null;
    const base = purchase || { ...(last || {}), price: lastPriced?.price ?? null };

    const name = h('input', { type: 'text', autocomplete: 'off', placeholder: '例如 舒潔衛生紙', value: product?.name || '' });
    const stockUnit = select(STOCK_UNITS, product?.stockUnit || '包');
    const qty = num(purchase?.qty ?? 1, 'numeric');
    const remains = purchase ? PLACE_IDS.map((id) => ({ id, input: num(Math.max(0, leftIn(purchase, id)), 'numeric') })) : null;
    const where = purchase ? null : placePicker(place || lastPlace());
    const category = isNew ? categorySelect('other') : null;
    let categoryTouched = false;
    const price = num(base.price);
    const packs = num(base.packs ?? 1);
    const size = num(base.size);
    const unit = select(Object.keys(UNITS), base.unit || '抽');
    const buyDate = h('input', { type: 'date', value: purchase?.buyDate || localDate(), max: '2099-12-31' });
    const expDate = h('input', { type: 'date', value: purchase?.expDate || '', max: '2099-12-31' });

    const su = () => (isNew ? stockUnit.value : product.stockUnit);
    const unitWord = h('span', { class: 'suffix' });
    const step = (d) => () => {
      qty.value = String(Math.max(1, (parseNumber(qty.value) || 0) + d));
      refresh();
    };
    const fName = field('商品名稱', name);
    const fQty = field('買了幾個', h('div', { class: 'stepper' }));
    fQty.querySelector('.stepper').append(h('button', { type: 'button', class: 'btn', 'aria-label': '少一個', onclick: step(-1) }, '−'), qty, h('button', { type: 'button', class: 'btn', 'aria-label': '多一個', onclick: step(1) }, '＋'), unitWord);
    qty.setAttribute('aria-label', '買了幾個');
    const fStock = field('用什麼單位算庫存', stockUnit, { hint: '拿一次就扣一個的那種單位' });
    const fPrice = field('價錢', price, { hint: '特價就填折扣後的價錢' });
    const fPacks = field('裡面幾入', packs);
    const fSize = field('每入多少', size);
    const fUnit = field('計量單位', unit);
    const fRemains = remains?.map((r) => ({ ...r, f: field(`${PLACES[r.id].short}還剩幾個`, r.input) }));
    const fCategory = isNew && field('分類', category);
    const categoryNote = h('p', { class: 'hint' });
    fCategory && fCategory.append(categoryNote);
    const showCategory = () => {
      if (!isNew) return;
      if (!categoryTouched) category.value = guessCategory(name.value) || 'other';
      categoryNote.textContent = CATEGORIES[category.value].note;
    };
    category?.addEventListener('change', () => {
      categoryTouched = true;
      showCategory();
    });
    const fBuy = field('購買日', buyDate);
    const fExp = field('過期日', expDate, { hint: '沒有就留空' });
    const summary = h('div', { class: 'summary', 'aria-live': 'polite' });
    const formError = h('p', { class: 'field-error', role: 'alert' });

    const read = () => ({
      qty: parseNumber(qty.value), price: parseNumber(price.value), packs: parseNumber(packs.value), size: parseNumber(size.value), unit: unit.value,
      buyDate: buyDate.value, expDate: expDate.value || null, createdAt: purchase?.createdAt ?? Date.now(), id: purchase?.id,
    });
    const refresh = () => {
      showCategory();
      const u = su();
      unitWord.textContent = u;
      fPrice.querySelector('label').textContent = `一${u}多少錢（元）`;
      const one = (parseNumber(packs.value) ?? 1) === 1;
      fSize.querySelector('label').textContent = one ? `一${u}的量` : '每入的量';
      const v = read();
      if (!hasSpec(v)) return summary.replaceChildren(h('p', { class: 'quiet' }, '填好價錢和規格，這裡會算出單價'));
      const total = `一${u}共 ${fmt(totalContent(v))} ${UNITS[v.unit].base}`;
      const prev = previousPurchase(mine, v);
      summary.replaceChildren(
        v.price > 0 ? h('p', { class: 'summary-price' }, unitPriceText(v)) : h('p', { class: 'quiet' }, '填了價錢就會算單價'),
        h('p', { class: 'quiet' }, [total, v.price > 0 ? perOneText(v) : ''].filter(Boolean).join('，')),
        v.price > 0 && prev ? h('div', {}, changeNote(compare(prev, v, u), { long: true }), h('p', { class: 'quiet' }, `上次是 ${showDate(prev.buyDate)}，${fmtMoney(prev.price)} 元，${specText(prev)}`)) : '',
      );
    };

    const validate = (v) => {
      const bad = [];
      const check = (f, ok, msg) => {
        f.setError(ok ? '' : msg);
        if (!ok) bad.push(f);
      };
      if (isNew) check(fName, name.value.trim(), '請填商品名稱');
      check(fQty, Number.isInteger(v.qty) && v.qty >= 1 && v.qty <= 9999, '請填 1 以上的整數');
      check(fPrice, price.value.trim() === '' || v.price > 0, '請填大於 0 的數字，不知道就留空');
      check(fPacks, v.packs > 0, '請填大於 0 的數字，沒有分小包就填 1');
      check(fSize, v.size > 0, '請填大於 0 的數字');
      check(fBuy, v.buyDate, '請選購買日');
      check(fExp, !v.expDate || !v.buyDate || v.expDate >= v.buyDate, '過期日比購買日還早，看看是不是選錯年份');
      if (fRemains) {
        const left = fRemains.map(({ input }) => parseNumber(input.value));
        fRemains.forEach(({ f }, i) => check(f, Number.isInteger(left[i]) && left[i] >= 0 && left[i] <= v.qty, `請填 0 到 ${v.qty ?? ''} 的整數`));
        if (!bad.length) check(fRemains[1].f, left[0] + left[1] <= v.qty, `這次只買了 ${v.qty} 個，兩邊加起來不能更多`);
      }
      if (bad.length) (bad[0].querySelector('input,select')).focus();
      return !bad.length;
    };

    const save = (again) => {
      const v = read();
      if (!validate(v)) return;
      const now = Date.now();
      const ops = [];
      let p = product;
      if (isNew) {
        p = { id: newId(), name: name.value.trim(), stockUnit: stockUnit.value, category: category.value, barcodes: barcode ? [barcode] : [], createdAt: now, updatedAt: now };
        ops.push(setDoc('products', p));
      } else if (barcode && !product.barcodes.includes(barcode)) {
        p = { ...product, barcodes: [...product.barcodes, barcode], updatedAt: now };
        ops.push(setDoc('products', p));
      }
      const doc = {
        ...(purchase || { id: newId(), productId: p.id, barcode: barcode || null, createdAt: now }),
        qty: v.qty, price: v.price, packs: v.packs, size: v.size, unit: v.unit, buyDate: v.buyDate, expDate: v.expDate,
      };
      for (const id of PLACE_IDS) {
        doc[PLACES[id].field] = purchase ? parseNumber(remains.find((r) => r.id === id).input.value) : id === where.value ? v.qty : 0;
      }
      ops.push(setDoc('purchases', doc));
      try {
        store.write(ops);
      } catch (e) {
        formError.textContent = `沒有存成功：${e.message}`;
        return;
      }
      if (where) rememberPlace(where.value);
      result = { saved: doc, product: p, place: where?.value, again };
      sheet.close();
    };

    // 新條碼可能只是舊商品換包裝。接到同一個商品，價格變化才追得到。
    const linkable = isNew && barcode ? [...state.products].sort((a, b) => a.name.localeCompare(b.name, 'zh-TW')) : [];
    const linker = linkable.length
      ? h('div', { class: 'linker' },
        h('label', { for: 'link' }, '其實是買過的商品，只是換了包裝？'),
        h('select', { id: 'link', onchange: (e) => {
          const target = state.products.find((p) => p.id === e.target.value);
          if (!target) return;
          result = { relink: target };
          sheet.close();
        } }, h('option', { value: '' }, '不是，這是新商品'), linkable.map((p) => h('option', { value: p.id }, p.name))))
      : null;

    const have = product ? stockOf(mine) : 0;
    const split = PLACE_IDS.map((id) => ({ id, n: stockOf(mine, id) })).filter((x) => x.n > 0).map((x) => `${PLACES[x.id].short} ${x.n}`).join('、');
    const note = product && !purchase ? CATEGORIES[categoryOf(product)] : null;
    const takeOut = onTakeOut && have > 0
      ? h('div', { class: 'take-strip' }, h('span', {}, `儲藏室現在有 ${have} ${product.stockUnit}（${split}）`), h('button', { class: 'btn', type: 'button', onclick: () => { result = { takeOut: true }; sheet.close(); } }, `改成取出 1 ${product.stockUnit}`))
      : null;

    const form = h('form', { class: 'form', novalidate: true, oninput: refresh, onsubmit: (e) => { e.preventDefault(); save(false); } },
      takeOut, linker,
      isNew ? fName : h('p', { class: 'form-name' }, product.name),
      note?.note && h('p', { class: 'quiet' }, `${note.name}：${note.note}`),
      barcode && h('p', { class: 'quiet code' }, `條碼 ${barcode}`),
      fCategory,
      where && h('div', { class: 'field' }, h('span', { class: 'label' }, '放在哪裡'), where.el),
      h('div', { class: 'cols' }, fQty, isNew ? fStock : null),
      fRemains && h('div', {}, h('div', { class: 'cols' }, fRemains.map((r) => r.f)), h('p', { class: 'hint' }, '數量跟實際對不上，或放錯儲藏室，直接改這裡')),
      h('fieldset', {}, h('legend', {}, !isNew && !purchase && last ? '價錢和規格（先帶出上次的，有變就改）' : '價錢和規格'), fPrice, h('div', { class: 'cols three' }, fPacks, fSize, fUnit), h('p', { class: 'hint' }, '一串 24 包、每包 100 抽，就填 24 和 100。一瓶 1500 ml，就填 1 和 1500。'), summary),
      h('div', { class: 'cols' }, fBuy, fExp),
      formError,
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn btn-go' }, purchase ? '存好修改' : '放進儲藏室'),
        !purchase && h('button', { class: 'btn', type: 'button', onclick: () => save(true) }, '存好，再掃一個'),
        purchase && h('button', { class: 'btn btn-text-danger', type: 'button', onclick: async () => {
          if (!(await confirmBox('刪除這筆購買紀錄？', '這一批的庫存和價格紀錄都會消失，不能復原。', '刪除'))) return;
          store.write([removeDoc('purchases', purchase.id)]);
          result = { deleted: true };
          sheet.close();
        } }, '刪除這筆紀錄')));

    const sheet = openSheet({ title: purchase ? '修改購買紀錄' : isNew ? '新商品' : '又買了一次', body: form, onClose: () => resolve(result) });
    refresh();
    if (isNew) name.focus();
  });
}

/** 修改商品名稱、單位、條碼 */
export function productForm({ store, product }) {
  return new Promise((resolve) => {
    let result = null;
    let codes = [...product.barcodes];
    const fName = field('商品名稱', h('input', { type: 'text', autocomplete: 'off', value: product.name }));
    const fUnit = field('庫存單位', select(STOCK_UNITS.includes(product.stockUnit) ? STOCK_UNITS : [product.stockUnit, ...STOCK_UNITS], product.stockUnit));
    const fCategory = field('分類', categorySelect(categoryOf(product)));
    const list = h('ul', { class: 'codes' });
    const drawCodes = () => list.replaceChildren(...(codes.length ? codes.map((c) => h('li', {}, h('span', { class: 'code' }, c), h('button', { type: 'button', class: 'btn btn-small', onclick: () => { codes = codes.filter((x) => x !== c); drawCodes(); } }, '移除'))) : [h('li', { class: 'quiet' }, '沒有條碼')]));
    drawCodes();
    const err = h('p', { class: 'field-error', role: 'alert' });
    const form = h('form', { class: 'form', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      const n = fName.control.value.trim();
      fName.setError(n ? '' : '請填商品名稱');
      if (!n) return;
      try {
        store.write([setDoc('products', { ...product, name: n, stockUnit: fUnit.control.value, category: fCategory.control.value, barcodes: codes, updatedAt: Date.now() })]);
      } catch (x) {
        err.textContent = x.message;
        return;
      }
      result = { saved: true };
      sheet.close();
    } }, fName, fCategory, fUnit, h('div', { class: 'field' }, h('span', { class: 'label' }, '條碼'), list, h('p', { class: 'hint' }, '換包裝時會有新條碼。掃到新條碼時選「換了包裝」，就會加到這裡')), err,
    h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-go' }, '存好修改')));
    const sheet = openSheet({ title: '修改商品', body: form, onClose: () => resolve(result) });
  });
}
