import { h, icon, toast, confirmBox } from './ui/dom.js';
import { loginFirst, stockList, priceList, productPage } from './ui/views.js';
import { settingsPage, importOps } from './ui/settings.js';
import { purchaseForm, productForm } from './ui/form.js';
import { scan } from './ui/scan.js';
import { createStore, dataToMove, markMoved } from './store/index.js';
import { addTo, deleteProductOps } from './store/ops.js';
import { batches, stockOf, nextBatch } from './core/calc.js';
import { PLACES, PLACE_IDS, otherPlace } from './core/places.js';
import { askPlace } from './ui/place.js';

const $ = (id) => document.getElementById(id);
let store;
let settings;
let busy = false; // 掃描到存檔的流程一次只跑一個
const filter = { place: '', category: '' }; // 清單現在看哪個儲藏室、哪一類；空字串是全部

/* ---------- 動作 ---------- */

const act = {
  /** 沒指定儲藏室、兩邊又都有的時候，先問從哪裡拿 */
  async takeOut(productId, { place = null, purchaseId = null } = {}) {
    const mine = () => store.getState().purchases.filter((p) => p.productId === productId);
    const product = store.getState().products.find((p) => p.id === productId);
    if (!product) return;
    const u = product.stockUnit;
    let from = place && stockOf(mine(), place) ? place : null;
    if (!from) {
      const stocked = PLACE_IDS.map((id) => ({ place: id, n: stockOf(mine(), id) })).filter((x) => x.n > 0);
      from = stocked.length > 1 ? await askPlace(`從哪裡拿${product.name}？`, stocked.map((x) => ({ place: x.place, text: `有 ${x.n} ${u}` }))) : stocked[0]?.place;
    }
    if (!from) return;
    const list = batches(mine(), from);
    const batch = list.find((b) => !purchaseId || b.purchase.id === purchaseId);
    if (!batch) return;
    const { short, field } = PLACES[from];
    const { id } = batch.purchase;
    if (!attempt(() => store.write([addTo('purchases', id, { [field]: -1 })]))) return;
    // 雲端版的畫面更新比這行晚一點點，所以用拿之前的數量自己減 1
    const left = list.reduce((n, b) => n + b.left, 0) - 1;
    toast(`從${short}取出 1 ${u}${product.name}，${short}剩 ${left} ${u}`, {
      label: '復原',
      run: () => attempt(() => store.write([addTo('purchases', id, { [field]: 1 })])),
    });
  },
  /** 搬 1 個到另一個儲藏室，先搬最快過期的那批 */
  move(productId, from) {
    const state = store.getState();
    const product = state.products.find((p) => p.id === productId);
    const batch = nextBatch(state.purchases.filter((p) => p.productId === productId), from);
    if (!product || !batch) return;
    const to = otherPlace(from);
    const { id } = batch.purchase;
    const shift = (a, b) => attempt(() => store.write([addTo('purchases', id, { [PLACES[a].field]: -1, [PLACES[b].field]: 1 })]));
    if (shift(from, to)) toast(`搬了 1 ${product.stockUnit}${product.name}到${PLACES[to].short}`, { label: '復原', run: () => shift(to, from) });
  },
  setFilter(change) {
    Object.assign(filter, change);
    render();
  },
  async buyAgain(product, barcode = '') {
    const r = await purchaseForm({ store, product, barcode, place: filter.place });
    if (r?.saved) await afterSave(r);
  },
  async addWithoutBarcode() {
    const r = await purchaseForm({ store, place: filter.place });
    if (r?.saved) await afterSave(r);
  },
  async editPurchase(product, purchase) {
    const r = await purchaseForm({ store, product, purchase });
    if (r?.saved) toast('修改存好了');
    if (r?.deleted) toast('刪掉了');
  },
  async editProduct(product) {
    if (await productForm({ store, product })) toast('修改存好了');
  },
  async deleteProduct(product) {
    const n = store.getState().purchases.filter((p) => p.productId === product.id).length;
    if (!(await confirmBox(`刪除「${product.name}」？`, `連同 ${n} 筆購買和價格紀錄一起刪掉，不能復原。東西只是用完的話不用刪，留著才能追蹤價格。`, '刪除'))) return;
    if (attempt(() => store.write(deleteProductOps(store.getState(), product.id)))) {
      location.hash = '#/';
      toast(`「${product.name}」刪掉了`);
    }
  },
};

function attempt(fn) {
  try {
    fn();
    return true;
  } catch (e) {
    toast(`沒有存成功：${e.message}`);
    return false;
  }
}
const savedText = ({ saved, product, place }) => `${PLACES[place].short}放進 ${saved.qty} ${product.stockUnit}${product.name}`;
async function afterSave(r) {
  if (r.again) return scanFlow(savedText(r));
  toast(savedText(r));
}

/** 掃條碼 → 認得：帶出上次的規格；不認得：填新商品 */
async function scanFlow(notice = '') {
  const hit = await scan({ notice, allowNoBarcode: store.getState().canEdit });
  if (!hit) return;
  const state = store.getState();
  let product = hit.code ? state.products.find((p) => p.barcodes.includes(hit.code)) : null;
  if (!state.canEdit) {
    if (product) location.hash = `#/p/${product.id}`;
    else toast(`條碼 ${hit.code} 還沒有登記過`);
    return;
  }
  let r = await purchaseForm({ store, product, barcode: hit.code, onTakeOut: !!product, place: filter.place });
  if (r?.relink) {
    product = r.relink;
    r = await purchaseForm({ store, product, barcode: hit.code, place: filter.place });
  }
  if (r?.takeOut) await act.takeOut(product.id, { place: filter.place });
  if (r?.saved) await afterSave(r);
}
async function startScan() {
  if (busy) return;
  if (store.getState().needLogin) return void (location.hash = '#/settings');
  busy = true;
  try {
    await scanFlow();
  } finally {
    busy = false;
  }
}

/* ---------- 畫面 ---------- */

const route = () => {
  const [, page = '', id = ''] = location.hash.split('/');
  return { page: { p: 'product', price: 'price', settings: 'settings' }[page] || 'stock', id: decodeURIComponent(id) };
};
let shownKey = '';
let shownData = '';

function render() {
  const state = store.getState();
  const { page, id } = route();
  const key = `${page}/${id}`;
  const moved = key !== shownKey;
  shownKey = key;

  const title = { stock: '儲藏室', price: '單價', settings: '設定' }[page] || state.products.find((p) => p.id === id)?.name || '商品';
  $('title').textContent = title;
  document.title = page === 'stock' ? '儲藏室' : `${title}｜儲藏室`;
  $('back').hidden = page !== 'product' && page !== 'settings';
  $('gear').hidden = page === 'settings';
  $('search-box').hidden = page !== 'stock' || !state.products.length;
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.page === page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  drawStatus(state);

  if (page === 'settings') {
    if (moved || !settings) {
      settings = settingsPage(store);
      shownData = '';
      $('view').replaceChildren(...settings.el);
    }
    settings.update(state);
  } else {
    settings = null;
    // 只有同步狀態變了、內容沒變時不重畫，正在看的圖才不會閃
    const data = JSON.stringify([key, new Date().toDateString(), page === 'stock' && [$('search').value, filter], state.ready, state.needLogin, state.canEdit, state.products, state.purchases]);
    if (data === shownData) return;
    shownData = data;
    const focused = $('view').contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.textContent : null;
    const content = state.needLogin ? loginFirst() : page === 'stock' ? stockList(state, $('search').value, act, filter) : page === 'price' ? priceList(state) : productPage(state, id, act);
    $('view').replaceChildren(...content.filter(Boolean));
    if (focused && !moved) [...$('view').querySelectorAll('button, a, select')].find((b) => (b.getAttribute('aria-label') || b.textContent) === focused)?.focus({ preventScroll: true });
  }
  if (moved) scrollTo(0, 0);
}

function drawStatus(state) {
  const el = $('status');
  let text = '';
  let cls = '';
  if (state.mode === 'local') text = '只存在這支手機';
  else if (state.needLogin) text = '還沒登入';
  else if (state.pending) {
    text = `${state.pending} 筆還沒上傳`;
    cls = 'wait';
  } else if (!state.ready) text = '讀取中';
  else if (!state.online) text = '離線';
  else text = '已同步';
  el.textContent = text;
  el.className = `status ${cls}`;

  const notes = [];
  if (state.error) notes.push(h('p', { class: 'banner bad', role: 'alert' }, state.error));
  if (state.mode === 'cloud' && !state.offlineOk && state.canEdit) notes.push(h('p', { class: 'banner bad' }, '這個瀏覽器存不住離線資料。不要在沒網路的地方用它登記，會不見。'));
  if (state.mode === 'cloud' && state.pending > 0 && !state.online) notes.push(h('p', { class: 'banner' }, '修改都存在手機裡了。回到有網路的地方打開這個程式，就會自動上傳。'));
  const move = state.canEdit && state.ready ? dataToMove() : null;
  if (move) {
    notes.push(h('div', { class: 'banner' }, h('span', {}, `這支手機裡有 ${move.products.length} 樣東西還沒搬上雲端。`), h('button', { class: 'btn btn-small', type: 'button', onclick: () => {
      if (attempt(() => store.write(importOps(move)))) {
        markMoved();
        toast('搬上雲端了');
        render();
      }
    } }, '搬上去')));
  }
  $('banners').replaceChildren(...notes);
}

/* ---------- 離線可用與更新 ---------- */

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const offer = (worker) => toast('有新版本', { label: '更新', sticky: true, run: () => worker.postMessage('activate') });
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) location.reload();
    hadController = true;
    if (route().page === 'settings') render();
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    if (reg.waiting && hadController) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => w.state === 'installed' && hadController && offer(w));
    });
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && navigator.onLine && reg.update().catch(() => {}));
  }, (e) => console.error('service worker', e));
}

async function main() {
  $('back').append(icon('back'));
  $('gear').append(icon('gear'));
  document.querySelector('[data-page=stock]').prepend(icon('shelf'));
  document.querySelector('[data-page=price]').prepend(icon('price'));
  $('scan').prepend(icon('scan'));
  $('scan').onclick = startScan;
  $('back').onclick = () => (location.hash = '#/');
  $('search').oninput = () => store && render();

  setupServiceWorker();
  store = await createStore();
  store.subscribe(render);
  addEventListener('hashchange', () => {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    render();
  });
  // 請瀏覽器不要為了省空間清掉離線資料
  navigator.storage?.persist?.().catch(() => {});
  // 放著過夜也要更新「剩幾天到期」
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && render());
}
main().catch((e) => {
  console.error(e);
  $('view').replaceChildren(h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, '程式沒有順利打開'), h('p', {}, String(e?.message || e)), h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, '重新整理')));
});
