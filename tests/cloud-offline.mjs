// 雲端版的離線測試：登入伺服器是模擬的，Firestore 完全連不上（模擬地下室）。
// 驗證：離線時能不能改、關掉重開修改還在不在、待上傳的數字對不對、網路「有訊號但不通」時多久能用。
// 沒有驗證的：真正連上 Firebase 後的上傳，見 cloud-sync.mjs（模擬的 Firebase）和 docs/雲端設定.md 最後的手機測試。
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { serve, OUT } from './helpers.mjs';

const config = `export const firebaseConfig = { apiKey: 'test', authDomain: 'x.firebaseapp.com', projectId: 'demo-storeroom', appId: '1:1:web:1' };`;
const site = await serve({ 'config.js': config });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
let net = 'login-ok'; // login-ok：登入伺服器正常；dead：連線都卡住不回應；off：馬上失敗
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (exp) => `${b64({ alg: 'none' })}.${b64({ sub: 'u1', user_id: 'u1', email: 'me@example.com', iat: exp - 3600, exp })}.x`;
await ctx.route(/googleapis\.com/, async (route) => {
  const url = route.request().url();
  if (net === 'dead') return; // 永遠不回應
  if (net === 'off' || url.includes('firestore')) return route.abort('internetdisconnected');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  if (url.includes('signInWithPassword')) {
    const ok = route.request().postDataJSON().password === 'right';
    return route.fulfill(ok ? { json: { idToken: token(exp), refreshToken: 'r', expiresIn: '3600', localId: 'u1', email: 'me@example.com', registered: true } } : { status: 400, json: { error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' } } });
  }
  if (url.includes('accounts:lookup')) return route.fulfill({ json: { users: [{ localId: 'u1', email: 'me@example.com', providerUserInfo: [] }] } });
  return route.fulfill({ json: { id_token: token(exp), access_token: token(exp), refresh_token: 'r', expires_in: '3600', user_id: 'u1' } });
});
// 能不能修改要連上 Firestore 才知道，這裡連不上，所以先假裝這支手機以前確認過（真的確認過程在 cloud-sync.mjs 測）
await ctx.addInitScript(() => location.protocol.startsWith('http') && localStorage.setItem('storeroom.editor', 'u1'));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    await page.screenshot({ path: `${OUT}/cloud-failed.png` });
    console.log(`FAIL ${name}\n${e.stack}`);
    process.exitCode = 1;
    throw e;
  }
};
const status = (t) => page.locator('#status').getByText(t, { exact: true }).waitFor();
const fill = (label, v) => page.getByLabel(label, { exact: true }).fill(v);
const addByHand = async (name, qty) => {
  await page.getByRole('button', { name: '掃條碼' }).click();
  await page.getByRole('button', { name: '這個沒有條碼' }).click();
  await fill('商品名稱', name);
  await page.getByLabel('用什麼單位算庫存').selectOption('串');
  await fill('買了幾個', String(qty));
  await fill('一串多少錢（元）', '350');
  await fill('裡面幾入', '24');
  await fill('每入的量', '100');
  await page.getByRole('button', { name: '放進儲藏室' }).click();
};

try {
  await step('沒登入：看不到庫存，只有登入按鈕', async () => {
    await page.goto(site.url);
    await page.getByText('家人登入才看得到').waitFor();
    assert.equal(await page.getByRole('button', { name: '沒有條碼，直接新增' }).count(), 0);
  });
  await step('密碼錯有清楚的說明；正確就登入', async () => {
    await page.getByRole('link', { name: '去登入' }).click();
    await fill('帳號', 'me@example.com');
    await fill('密碼', 'wrong');
    await page.getByRole('button', { name: '登入' }).click();
    await page.getByText('帳號或密碼不對').waitFor();
    await fill('密碼', 'right');
    await page.getByRole('button', { name: '登入' }).click();
    await page.getByText('已登入：me@example.com（可以修改）').waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.getByText('可以，程式已經存在手機裡').waitFor();
  });
  await step('資料庫連不上時照樣新增、取出，並標出還沒上傳', async () => {
    net = 'off';
    await page.getByRole('link', { name: '庫存' }).click();
    await addByHand('舒潔衛生紙', 4);
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).click();
    await page.getByText('從樓下取出 1 串舒潔衛生紙，樓下剩 3 串').waitFor();
    await status('2 筆還沒上傳');
    await page.getByText('修改都存在手機裡了').waitFor();
    await page.screenshot({ path: `${OUT}/10-cloud-offline.png` });
  });
  await step('完全斷網、關掉分頁再打開：登入、資料、待上傳都還在', async () => {
    await ctx.setOffline(true);
    await page.goto('about:blank');
    const t = Date.now();
    await page.goto(site.url);
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).waitFor();
    console.log(`     斷網重開 ${Date.now() - t} ms`);
    assert.equal(await page.locator('.qty b').first().textContent(), '3');
    await status('2 筆還沒上傳');
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).click();
    await page.getByText('剩 2 串').waitFor();
    await page.waitForTimeout(500); // 寫進手機
    await page.reload();
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).waitFor();
    assert.equal(await page.locator('.qty b').first().textContent(), '2');
  });
  await step('有訊號但不通（連線全部卡住）：幾秒內就能用，不會被登出', async () => {
    await ctx.setOffline(false);
    net = 'dead';
    await page.goto('about:blank');
    const t = Date.now();
    await page.goto(site.url);
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).waitFor({ timeout: 15000 });
    const ms = Date.now() - t;
    console.log(`     卡住的網路重開 ${ms} ms`);
    assert.ok(ms < 6000, `${ms} ms 太久`);
    await page.getByRole('button', { name: '取出 1 串 舒潔衛生紙' }).click();
    await page.getByText('剩 1 串').waitFor();
  });
  await step('離線搬 1 串到家裡，重開還在', async () => {
    await page.goto(`${site.url}#/`);
    await page.getByRole('link', { name: /舒潔衛生紙/ }).click();
    await page.getByRole('button', { name: '搬 1 串到家裡' }).click();
    await page.getByRole('heading', { name: '家裡儲藏室 1 串' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: /^樓下儲藏室/ }).count(), 0);
    await page.waitForTimeout(500);
    await page.reload();
    await page.getByRole('heading', { name: '家裡儲藏室 1 串' }).waitFor({ timeout: 15000 });
  });
  await step('還有修改沒上傳時不能登出，免得卡住', async () => {
    await page.goto(`${site.url}#/settings`);
    await page.getByRole('button', { name: '登出' }).click();
    await page.getByText('還有修改沒上傳').first().waitFor();
    await page.getByText('已登入：me@example.com（可以修改）').waitFor();
  });
  await step('沒有程式錯誤', async () => assert.deepEqual(errors, []));
} catch { /* 已經印出來了 */ } finally {
  await browser.close();
  site.close();
}
