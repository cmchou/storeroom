// 建立畫面元素的小工具。文字一律用 textContent 放進去，商品名稱裡有 < > 也不會出事。
const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'selected', 'open']);

function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  return append(el, kids);
}
export function s(tag, props = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) if (v != null) el.setAttribute(k, v);
  return append(el, kids);
}

const ICONS = {
  scan: 'M3 7V4a1 1 0 0 1 1-1h3M17 3h3a1 1 0 0 1 1 1v3M21 17v3a1 1 0 0 1-1 1h-3M7 21H4a1 1 0 0 1-1-1v-3M7 8v8M10.5 8v8M13.5 8v8M17 8v8',
  shelf: 'M4 3v18M20 3v18M4 9h16M4 17h16M8 9V5h5v4M9 17v-4h7v4',
  price: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V6M6 12l6-6 6 6',
  down: 'M12 5v13M6 12l6 6 6-6',
  torch: 'M8 3h8v4l-2 3v11h-4V10L8 7zM8 7h8',
  chevron: 'M9 5l7 7-7 7',
};
export const icon = (name) =>
  s('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

/** 蓋在上面的整頁視窗。回傳 { dialog, close } */
export function openSheet({ title, body, cls = '', onClose }) {
  const dialog = h('dialog', { class: `sheet ${cls}`, 'aria-label': title });
  const close = () => dialog.open && dialog.close();
  dialog.append(
    h('header', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', type: 'button', 'aria-label': '關閉', onclick: close }, icon('close'))),
    body,
  );
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}

export function confirmBox(title, text, action) {
  return new Promise((resolve) => {
    let yes = false;
    const dialog = h('dialog', { class: 'confirm', 'aria-label': title },
      h('h2', {}, title),
      h('p', {}, text),
      h('div', { class: 'row-end' },
        h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, '取消'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { yes = true; dialog.close(); } }, action)));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(yes);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let toastTimer;
export function toast(text, action) {
  const box = document.getElementById('toast');
  clearTimeout(toastTimer);
  box.replaceChildren(h('span', {}, text));
  if (action) box.append(h('button', { type: 'button', onclick: () => { hideToast(); action.run(); } }, action.label));
  box.classList.add('show');
  toastTimer = setTimeout(hideToast, action?.sticky ? 60000 : 6000);
}
export function hideToast() {
  document.getElementById('toast').classList.remove('show');
}
