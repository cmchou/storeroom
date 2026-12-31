// 操作測試：真的瀏覽器、真的掃描程式、假鏡頭。CHROME=瀏覽器路徑 npm run test:e2e
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { serve, barcodeVideo, OUT } from './helpers.mjs';

const CODE = '4710000000011';
const video = await barcodeVideo(CODE);
// config.js 已經接上真的 Firebase；操作測試改用只存在手機的模式，不會碰到真的資料
const site = await serve({ 'config.js': 'export const firebaseConfig = null;\n' });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`],
});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'zh-TW', timezoneId: 'Asia/Taipei', permissions: ['camera'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    await shot('failed');
    console.log(`FAIL ${name}\n${e.stack}`);
    process.exitCode = 1;
    throw e;
  }
};
const fill = (label, v) => page.getByLabel(label, { exact: true }).fill(v);
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('storeroom.v1')));
/** 衛生紙現在 [樓下, 家裡] 各剩幾串 */
const tissue = async () => {
  const d = await data();
  const { id } = d.products.find((p) => p.name === '舒潔衛生紙');
  return d.purchases.filter((p) => p.productId === id).reduce((s, p) => [s[0] + p.remaining, s[1] + (p.remainingHome || 0)], [0, 0]);
};

try {
  await step('打開是空的架子', async () => {
    await page.goto(site.url);
    await page.getByText('架上還沒有東西').waitFor();
    await shot('01-empty');
  });
  await step('掃新條碼 → 空白表單 → 算出單價 → 存 4 串', async () => {
    await page.getByRole('button', { name: '掃條碼' }).click();
    await page.getByRole('heading', { name: '新商品' }).waitFor({ timeout: 15000 });
    await page.getByText(`條碼 ${CODE}`).waitFor();
    await page.getByRole('button', { name: '放進儲藏室' }).click();
    await page.getByText('請填商品名稱').waitFor();
    await fill('商品名稱', '舒潔衛生紙');
    assert.equal(await page.getByText('請填商品名稱').count(), 0);
    await page.getByLabel('用什麼單位算庫存').selectOption('串');
    await fill('買了幾個', '4');
    await fill('一串多少錢（元）', '350');
    await fill('裡面幾入', '24');
    await fill('每入的量', '110');
    await page.getByText('每 100 抽 13.26 元').waitFor();
    await fill('購買日', '2026-11-03');
    await fill('過期日', '2029-11-01');
    // 分類從名稱猜；第一次預設放樓下
    assert.equal(await page.getByLabel('分類', { exact: true }).inputValue(), 'supply');
    await page.getByText('多買沒關係').waitFor();
    assert.equal(await page.getByRole('radio', { name: '樓下儲藏室' }).isChecked(), true);
    await shot('02-new-form');
    await page.getByRole('button', { name: '放進儲藏室' }).click();
    await page.getByText('樓下放進 4 串舒潔衛生紙').waitFor();
    const d = await data();
    assert.equal(d.products[0].barcodes[0], CODE);
    assert.equal(d.purchases[0].remaining, 4);
    assert.equal(d.purchases[0].remainingHome, 0);
    assert.equal(d.products[0].category, 'supply');
  });
  await step('取出 1 → 剩 3；復原 → 4；再取出 → 3', async () => {
    const take = page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' });
    await take.click();
    await page.getByText('剩 3 串').waitFor();
    await page.getByRole('button', { name: '復原' }).click();
    assert.equal((await data()).purchases[0].remaining, 4);
    await take.click();
    assert.equal((await data()).purchases[0].remaining, 3);
  });
  await step('再掃同一個條碼 → 帶出上次規格 → 110 抽改 100 抽，抓到變相漲價', async () => {
    await page.getByRole('button', { name: '掃條碼' }).click();
    await page.getByRole('heading', { name: '又買了一次' }).waitFor({ timeout: 15000 });
    assert.equal(await page.getByLabel('一串多少錢（元）').inputValue(), '350');
    assert.equal(await page.getByLabel('每入的量').inputValue(), '110');
    await page.getByText('儲藏室現在有 3 串').waitFor();
    await fill('每入的量', '100');
    await page.getByText('變相漲價').waitFor();
    await page.getByText('每抽比上次貴 10%：內容少了 9.1%（每入 110 → 100 抽），價錢沒變').waitFor();
    await fill('購買日', '2026-12-01');
    await fill('過期日', '2027-01-15');
    await shot('03-again-form');
    await page.getByRole('button', { name: '放進儲藏室' }).click();
    await page.getByText('放進 1 串舒潔衛生紙').waitFor();
  });
  await step('同一個條碼不會多出一個商品；取出先用快過期的那批', async () => {
    let d = await data();
    assert.equal(d.products.length, 1);
    assert.equal(d.purchases.length, 2);
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).click();
    d = await data();
    assert.equal(d.purchases.find((p) => p.expDate === '2027-01-15').remaining, 0);
    assert.equal(d.purchases.find((p) => p.expDate === '2029-11-01').remaining, 3);
    await page.getByRole('button', { name: '復原' }).click();
  });
  await step('掃到已有庫存的商品，可以改成取出', async () => {
    await page.getByRole('button', { name: '掃條碼' }).click();
    await page.getByRole('button', { name: '改成取出 1 串' }).click({ timeout: 15000 });
    await page.getByText('從樓下取出 1 串舒潔衛生紙，樓下剩 3 串').waitFor();
    await page.getByRole('button', { name: '復原' }).click();
  });
  await step('沒有條碼的商品：洗髮精 1,500 ml', async () => {
    await page.getByRole('button', { name: '掃條碼' }).click();
    // 假鏡頭一直有條碼，所以先擋住掃描結果，改按「沒有條碼」
    await page.getByRole('heading', { name: /又買了一次|掃條碼/ }).first().waitFor();
    await page.getByRole('heading', { name: '又買了一次' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: '關閉' }).click();
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('x', 'NotAllowedError'); }; });
    await page.getByRole('button', { name: '掃條碼' }).click();
    await page.getByText('沒有鏡頭的使用權限').waitFor();
    await shot('04-no-camera');
    await page.getByRole('button', { name: '這個沒有條碼' }).click();
    await fill('商品名稱', '多芬洗髮精 <b>1500</b>');
    await page.getByLabel('用什麼單位算庫存').selectOption('瓶');
    await page.getByLabel('計量單位').selectOption('ml');
    await fill('一瓶多少錢（元）', '２９９');
    await fill('一瓶的量', '1,500');
    await page.getByText('每 100 ml 19.93 元').waitFor();
    await page.getByRole('button', { name: '放進儲藏室' }).click();
    await page.getByText('多芬洗髮精 <b>1500</b>').first().waitFor();
  });
  await step('自己輸入條碼：打錯會提醒；新條碼可以接到舊商品（換包裝）', async () => {
    await page.getByRole('button', { name: '掃條碼' }).click();
    await page.getByLabel('或自己輸入條碼').fill('4006381333932');
    await page.getByRole('button', { name: '確定' }).click();
    await page.getByText('檢查碼對不上').waitFor();
    await page.getByLabel('或自己輸入條碼').fill('4006381333931');
    await page.getByRole('button', { name: '確定' }).click();
    await page.getByLabel('其實是買過的商品，只是換了包裝？').selectOption({ label: '舒潔衛生紙' });
    await page.getByRole('heading', { name: '又買了一次' }).waitFor();
    await fill('一串多少錢（元）', '370');
    await fill('買了幾個', '2');
    await fill('購買日', '2026-12-29');
    await page.getByText('每抽比上次貴 5.7%').waitFor();
    await page.getByRole('button', { name: '放進儲藏室' }).click();
    const d = await data();
    assert.deepEqual(d.products.find((p) => p.name === '舒潔衛生紙').barcodes, [CODE, '4006381333931']);
    await page.waitForTimeout(300);
    await shot('05-stock');
  });
  await step('商品頁：庫存、統計、兩張圖、購買紀錄', async () => {
    await page.getByRole('link', { name: /舒潔衛生紙/ }).click();
    await page.getByText('串在儲藏室').waitFor();
    assert.equal(await page.locator('.hero-qty b').textContent(), '6');
    assert.equal(await page.locator('.chart svg').count(), 2);
    assert.equal(await page.locator('.chart').first().locator('.dot').count(), 3);
    // 平均＝(350*4+350*1+370*2)/(2640*4+2400*1+2400*2)*100
    await page.getByText('14.02 元', { exact: true }).waitFor();
    await page.screenshot({ path: `${OUT}/06-product.png`, fullPage: true });
    await page.locator('.chart svg').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const box = await page.locator('.chart svg').first().boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 60);
    await page.locator('.chart-tip.show').first().waitFor();
    await page.locator('.chart').first().screenshot({ path: `${OUT}/07-tip.png` });
  });
  await step('修改紀錄：剩下數量不能超過買的數量', async () => {
    await page.getByRole('button', { name: '修改 2026/12/29 的紀錄' }).click();
    await fill('樓下還剩幾個', '5');
    await page.getByRole('button', { name: '存好修改' }).click();
    await page.getByText('請填 0 到 2 的整數').waitFor();
    await fill('樓下還剩幾個', '2');
    await fill('家裡還剩幾個', '1');
    await page.getByRole('button', { name: '存好修改' }).click();
    await page.getByText('兩邊加起來不能更多').waitFor();
    await fill('樓下還剩幾個', '1');
    await fill('家裡還剩幾個', '0');
    await page.getByRole('button', { name: '存好修改' }).click();
    await page.getByText('修改存好了').waitFor();
    assert.equal(await page.locator('.hero-qty b').textContent(), '5');
  });
  await step('搬 1 串到家裡：總數不變、購買紀錄不會變多；可以復原', async () => {
    const n = (await data()).purchases.length;
    await page.getByRole('button', { name: '搬 1 串到家裡' }).click();
    await page.getByText('搬了 1 串舒潔衛生紙到家裡').waitFor();
    assert.deepEqual(await tissue(), [4, 1]);
    await page.getByRole('button', { name: '復原' }).click();
    assert.deepEqual(await tissue(), [5, 0]);
    await page.getByRole('button', { name: '搬 1 串到家裡' }).click();
    assert.deepEqual(await tissue(), [4, 1]);
    assert.equal((await data()).purchases.length, n);
    assert.equal(await page.locator('.hero-qty b').textContent(), '5');
    await page.getByRole('heading', { name: '家裡儲藏室 1 串' }).waitFor();
    await page.screenshot({ path: `${OUT}/10-two-places.png`, fullPage: true });
  });
  await step('兩邊都有時，取出會先問從哪裡拿；取消就不扣', async () => {
    await page.getByRole('button', { name: '取出 1 串', exact: true }).first().click();
    await page.getByRole('heading', { name: '從哪裡拿舒潔衛生紙？' }).waitFor();
    await shot('11-ask-place');
    await page.getByRole('button', { name: '取消' }).click();
    assert.deepEqual(await tissue(), [4, 1]);
    await page.getByRole('button', { name: '取出 1 串', exact: true }).first().click();
    await page.getByRole('button', { name: /家裡儲藏室/ }).click();
    await page.getByText('從家裡取出 1 串舒潔衛生紙，家裡剩 0 串').waitFor();
    await page.getByRole('button', { name: '復原' }).click();
    assert.deepEqual(await tissue(), [4, 1]);
  });
  await step('清單切換儲藏室和分類', async () => {
    await page.getByRole('link', { name: '庫存', exact: true }).click();
    await page.getByText('樓下 4、家裡 1').waitFor();
    await page.waitForTimeout(200);
    await shot('12-list-all');
    await page.getByRole('button', { name: '家裡', exact: true }).click();
    assert.equal(await page.locator('.item').count(), 1);
    assert.equal(await page.locator('.item .qty b').textContent(), '1');
    await shot('13-list-home');
    // 正在看家裡，放東西就先選家裡；取出不用再問
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).click();
    await page.getByText('從家裡取出 1 串舒潔衛生紙').waitFor();
    await page.getByText('家裡儲藏室現在沒有東西').waitFor();
    await page.getByRole('button', { name: '復原' }).click();
    await page.getByRole('button', { name: '全部', exact: true }).click();
    await page.getByLabel('分類', { exact: true }).selectOption({ label: '清潔洗沐' });
    assert.equal(await page.locator('.item').count(), 1);
    await page.getByRole('link', { name: /多芬/ }).waitFor();
    await page.getByRole('button', { name: '家裡', exact: true }).click();
    await page.getByText('家裡儲藏室的「清潔洗沐」這一類現在沒有東西').waitFor();
    await page.getByRole('button', { name: '看全部' }).click();
    assert.equal(await page.locator('.item').count(), 2);
  });
  await step('改分類；放在哪裡會記住上次選的', async () => {
    await page.getByRole('link', { name: /多芬/ }).click();
    await page.getByRole('button', { name: '修改名稱、分類、條碼' }).click();
    await page.getByLabel('分類', { exact: true }).selectOption({ label: '其他' });
    await page.getByRole('button', { name: '存好修改' }).click();
    await page.getByText('分類：其他').waitFor();
    await page.getByRole('button', { name: '又買了' }).click();
    await page.getByRole('radio', { name: '家裡儲藏室' }).check();
    await page.getByRole('button', { name: '放進儲藏室' }).click();
    await page.getByText('家裡放進 1 瓶').waitFor();
    await page.getByRole('button', { name: '又買了' }).click();
    assert.equal(await page.getByRole('radio', { name: '家裡儲藏室' }).isChecked(), true);
    await page.getByRole('button', { name: '關閉' }).click();
  });
  await step('單價總覽', async () => {
    await page.getByRole('link', { name: '單價' }).click();
    await page.getByText('▲ 貴 5.7%').waitFor();
    await page.waitForTimeout(200);
    await shot('08-price');
  });
  await step('沒網路時重新打開：程式和資料都還在，還能掃', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.goto(`${site.url}#/settings`);
    await page.getByText('可以，程式已經存在手機裡').waitFor();
    await page.screenshot({ path: `${OUT}/09-settings.png`, fullPage: true });
    site.close();
    await ctx.setOffline(true);
    await page.goto(site.url);
    await page.reload();
    await page.getByRole('link', { name: /舒潔衛生紙/ }).waitFor();
    await page.getByRole('button', { name: '掃條碼' }).click();
    await page.getByRole('heading', { name: '又買了一次' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: '改成取出 1 串' }).click();
    await page.getByRole('button', { name: /樓下儲藏室/ }).click();
    await page.getByText('樓下剩 3 串').waitFor();
  });
  await step('刪除商品要確認', async () => {
    await page.getByRole('link', { name: /多芬/ }).click();
    await page.getByRole('button', { name: '刪除商品' }).click();
    await page.getByRole('button', { name: '刪除', exact: true }).click();
    await page.getByText('刪掉了').waitFor();
    const d = await data();
    assert.equal(d.products.length, 1);
    assert.equal(d.purchases.length, 3);
  });
  await step('沒有橫向捲動、沒有程式錯誤', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)), []);
  });
} catch { /* 已經印出來了 */ } finally {
  await browser.close();
  site.close();
}
