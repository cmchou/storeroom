// 條碼整理：同一個商品不管掃出 UPC-A（12 碼）還是 EAN-13（前面補 0 的 13 碼），都存成同一個字串。

export function checkDigitOk(digits) {
  if (!/^\d{8}$|^\d{12,14}$/.test(digits)) return false;
  let sum = 0;
  for (let i = digits.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(digits[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

export function normalizeBarcode(raw) {
  const s = String(raw ?? '').normalize('NFKC').replace(/[\s-]/g, '');
  return /^\d{12}$/.test(s) && checkDigitOk(s) ? `0${s}` : s;
}

/** 手動輸入時的提醒；沒問題回傳空字串 */
export function barcodeProblem(raw) {
  const s = normalizeBarcode(raw);
  if (!s) return '請輸入條碼數字';
  if (!/^[\x21-\x7e]+$/.test(s)) return '條碼只會有數字或英文字母';
  if (/^(\d{8}|\d{12,14})$/.test(s) && !checkDigitOk(s)) return '這組數字的檢查碼對不上，看看有沒有打錯';
  return '';
}
