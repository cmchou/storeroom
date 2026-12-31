// 所有修改都用這三種動作表示。local.js（存在手機）和 cloud.js（Firebase）都吃同一套，
// 以後換資料庫或做手機 App，只要再寫一個吃同樣動作的 store 就好。
export const setDoc = (col, doc) => ({ type: 'set', col, doc });
/** by 例如 { remaining: -1, remainingHome: 1 }，同一份文件的幾個數字一次加減，不會只成功一半 */
export const addTo = (col, id, by) => ({ type: 'inc', col, id, by });
export const removeDoc = (col, id) => ({ type: 'delete', col, id });
export const newId = () =>
  crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** 找出要一起刪掉的購買紀錄 */
export const deleteProductOps = (state, productId) => [
  ...state.purchases.filter((p) => p.productId === productId).map((p) => removeDoc('purchases', p.id)),
  removeDoc('products', productId),
];
