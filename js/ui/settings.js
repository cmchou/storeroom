import { h, toast, confirmBox } from './dom.js';
import { toBackup, fromBackup, toCsv } from '../core/backup.js';
import { localDate } from '../core/calc.js';
import { setDoc } from '../store/ops.js';

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const importOps = (d) => [...d.products.map((p) => setDoc('products', p)), ...d.purchases.map((p) => setDoc('purchases', p))];

/** 登入表單要留住正在打的字，所以只建立一次，不跟著資料更新重畫 */
export function settingsPage(store) {
  const email = h('input', { id: 'email', type: 'text', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', required: true });
  const pass = h('input', { id: 'pass', type: 'password', autocomplete: 'current-password', required: true });
  const err = h('p', { class: 'field-error', role: 'alert' });
  const btn = h('button', { class: 'btn btn-go' }, '登入');
  const login = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    err.textContent = '';
    try {
      await store.signIn(email.value, pass.value);
      pass.value = '';
      toast('登入了');
    } catch (x) {
      err.textContent = x.message;
    }
    btn.disabled = false;
  } }, h('p', { class: 'quiet' }, '登入之後才看得到庫存和價錢。能不能修改，看用哪個帳號登入。'),
  h('div', { class: 'field' }, h('label', { for: 'email' }, '帳號'), email), h('div', { class: 'field' }, h('label', { for: 'pass' }, '密碼'), pass), err, h('div', {}, btn));

  const account = h('div', {});
  const sync = h('dl', { class: 'facts' });
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      const d = fromBackup(await f.text());
      if (!(await confirmBox('匯入備份？', `會放進 ${d.products.length} 樣商品、${d.purchases.length} 筆購買紀錄。同一筆資料會被備份檔裡的內容蓋掉，其他的不動。`, '匯入'))) return;
      store.write(importOps(d));
      toast('匯入好了');
    } catch (x) {
      toast(x.message);
    }
  } });
  const importBtn = h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, '匯入備份檔');

  const el = [
    h('section', { class: 'panel' }, h('h2', {}, '帳號'), account),
    h('section', { class: 'panel' }, h('h2', {}, '離線和同步'), sync),
    h('section', { class: 'panel' }, h('h2', {}, '裝到手機主畫面'),
      h('p', {}, 'iPhone：用 Safari 打開，按「分享」，選「加入主畫面」。Android：用 Chrome 打開，選單裡選「安裝應用程式」。'),
      h('p', { class: 'quiet' }, '要在地下室用的手機一定要裝。沒裝的話，Safari 可能會清掉很久沒開的網站資料，連同還沒上傳的紀錄。')),
    h('section', { class: 'panel' }, h('h2', {}, '備份'), h('div', { class: 'stack' },
      h('button', { class: 'btn', type: 'button', onclick: () => download(`儲藏室備份-${localDate()}.json`, JSON.stringify(toBackup(store.getState()), null, 1), 'application/json') }, '下載備份檔（JSON）'),
      h('button', { class: 'btn', type: 'button', onclick: () => download(`儲藏室購買紀錄-${localDate()}.csv`, toCsv(store.getState()), 'text/csv') }, '下載購買紀錄（CSV，Excel 可開）'),
      importBtn, file)),
  ];

  let shown = '';
  const update = async (state) => {
    const mode = state.mode === 'local' ? 'local' : state.user ? (state.canEdit ? 'edit' : 'view') : 'out';
    if (mode !== shown) {
      shown = mode;
      if (mode === 'local') account.replaceChildren(h('p', {}, '還沒接上雲端資料庫，現在的資料只存在這支手機，家人看不到。'), h('p', { class: 'quiet' }, '接上雲端之後，這裡會變成登入畫面，手機裡的資料可以一次搬上去。'));
      else if (mode === 'out') account.replaceChildren(login);
      else account.replaceChildren(h('p', {}, `已登入：${state.user.name}${state.canEdit ? '（可以修改）' : '（只能看）'}`), h('button', { class: 'btn', type: 'button', onclick: () => store.signOut().then(() => toast('登出了'), (x) => toast(x.message)) }, '登出'));
    }
    importBtn.hidden = !state.canEdit;
    const shell = await offlineReady();
    const fact = (k, v, ok) => [h('dt', {}, k), h('dd', { class: ok === false ? 'bad' : '' }, v)];
    sync.replaceChildren(...[
      fact('沒網路時能不能開', shell ? '可以，程式已經存在手機裡' : '還不行，連著網路把這一頁重新整理一次', shell),
      state.mode === 'cloud' ? fact('沒網路時的修改', state.offlineOk ? '會先存在手機，連上網路自動上傳' : '存不住。這個瀏覽器是無痕模式，或關閉了網站資料', state.offlineOk) : fact('資料放在哪', '只有這支手機'),
      state.mode === 'cloud' ? fact('現在的狀態', state.pending ? `還有 ${state.pending} 筆修改沒上傳` : state.online ? '全部同步好了' : '離線，沒有待上傳的修改') : [],
    ].flat());
  };
  return { el, update };
}

async function offlineReady() {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!reg?.active && !!(await caches.match('./index.html'));
}
