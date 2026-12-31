import { h } from './dom.js';
import { PLACES, PLACE_IDS } from '../core/places.js';

const LAST = 'storeroom.lastPlace';
/** 上次放在哪裡，這次就先選哪裡，連續登記不用每次重選 */
export const lastPlace = () => (PLACES[localStorage.getItem(LAST)] ? localStorage.getItem(LAST) : 'down');
export const rememberPlace = (place) => {
  try {
    localStorage.setItem(LAST, place);
  } catch { /* 記不住就算了，不影響存檔 */ }
};

/** 兩個地方都有的時候，問要從哪裡拿。回傳 place，取消回傳 null */
export function askPlace(title, options) {
  return new Promise((resolve) => {
    let picked = null;
    const dialog = h('dialog', { class: 'confirm', 'aria-label': title },
      h('h2', {}, title),
      h('div', { class: 'stack ask-place' }, options.map(({ place, text }) =>
        h('button', { class: 'btn btn-big', type: 'button', onclick: () => { picked = place; dialog.close(); } }, h('span', {}, PLACES[place].name), h('span', { class: 'quiet' }, text)))),
      h('div', { class: 'row-end' }, h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, '取消')));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(picked);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** 表單裡選放在哪裡 */
export function placePicker(value) {
  const el = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': '放在哪裡' }, PLACE_IDS.map((id) =>
    h('label', {}, h('input', { type: 'radio', name: 'place', value: id, checked: id === value }), h('span', {}, PLACES[id].name))));
  return { el, get value() { return el.querySelector('input:checked').value; } };
}
