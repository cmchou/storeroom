import { specText, unitPrice, byDate } from './calc.js';
import { CATEGORIES, categoryOf, leftIn } from './places.js';

export const BACKUP_VERSION = 1;

export function toBackup({ products, purchases }, now = new Date()) {
  return { app: 'storeroom', version: BACKUP_VERSION, exportedAt: now.toISOString(), products, purchases };
}

/** 檢查備份檔；有問題就丟出看得懂的錯誤 */
export function fromBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('這不是備份檔（內容不是 JSON）');
  }
  if (data?.app !== 'storeroom' || !Array.isArray(data.products) || !Array.isArray(data.purchases)) {
    throw new Error('這不是儲藏室程式匯出的備份檔');
  }
  if (data.version > BACKUP_VERSION) throw new Error('這份備份來自比較新的版本，請先更新程式');
  const okId = (x) => typeof x?.id === 'string' && x.id && !x.id.includes('/');
  const ids = new Set(data.products.filter(okId).map((p) => p.id));
  if (data.products.some((p) => !okId(p) || typeof p.name !== 'string')) throw new Error('備份檔裡有商品資料不完整');
  if (data.purchases.some((p) => !okId(p) || !ids.has(p.productId))) throw new Error('備份檔裡有購買紀錄找不到對應的商品');
  return { products: data.products, purchases: data.purchases };
}

const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`; // 避免 Excel 把文字當公式執行
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv({ products, purchases }) {
  const name = new Map(products.map((p) => [p.id, p]));
  const head = ['商品', '分類', '條碼', '購買日', '過期日', '數量', '樓下剩下', '家裡剩下', '單位', '每個價錢', '規格', '單價', '單價單位'];
  const rows = [...purchases].sort(byDate).map((p) => {
    const product = name.get(p.productId) || {};
    const u = unitPrice(p);
    // 條碼用 ="..." 保住開頭的 0
    const code = p.barcode ? `"=""${String(p.barcode).replaceAll('"', '')}"""` : '';
    return [cell(product.name), product.name ? CATEGORIES[categoryOf(product)].name : '', code, cell(p.buyDate), cell(p.expDate), p.qty, Math.max(0, leftIn(p, 'down')), Math.max(0, leftIn(p, 'home')), cell(product.stockUnit),
      p.price ?? '', cell(specText(p)), u ? Number(u.one.toPrecision(6)) : '', u ? cell(`元/${u.base}`) : ''].join(',');
  });
  return `\ufeff${[head.join(','), ...rows].join('\r\n')}\r\n`;
}
