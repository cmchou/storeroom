// 用官方的 Firebase 模擬器測真的登入、權限規則、上傳和兩支手機同步。需要 Java。跑法：npm run test:sync
import { chromium } from 'playwright';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { serve } from './helpers.mjs';

const AUTH = 'http://127.0.0.1:9099';
const DB = 'http://127.0.0.1:8080/v1/projects/demo-storeroom/databases/(default)/documents';
const signUp = async (name) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `${name}@home.example`, password: 'test-only', returnSecureToken: true }) });
  assert.ok(r.ok, await r.clone().text());
  return (await r.json()).idToken;
};
const tokens = { jamie: await signUp('jamie'), family: await signUp('family'), stranger: await signUp('stranger') };
const api = async (who, path, init = {}) => (await fetch(`${DB}/${path}`, { ...init, headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) } })).status;

// 跟正式版一樣的 Firebase 套件，只差在連到模擬器
const out = await build({
  bundle: true, format: 'esm', write: false, target: ['chrome100'],
  stdin: { resolveDir: process.cwd(), contents: `
    import { initializeAuth as ia, connectAuthEmulator } from 'firebase/auth';
    import { initializeFirestore as ifs, connectFirestoreEmulator } from 'firebase/firestore';
    export { initializeApp } from 'firebase/app';
    export { indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
    export { persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, writeBatch, increment, waitForPendingWrites, enableNetwork, disableNetwork } from 'firebase/firestore';
    export const initializeAuth = (...a) => { const x = ia(...a); connectAuthEmulator(x, '${AUTH}', { disableWarnings: true }); return x; };
    export const initializeFirestore = (...a) => { const x = ifs(...a); connectFirestoreEmulator(x, '127.0.0.1', 8080); return x; };` },
});
const site = await serve({
  'config.js': "export const firebaseConfig = { apiKey: 'x', projectId: 'demo-storeroom', appId: '1:1:web:1' };",
  'vendor/firebase.js': out.outputFiles[0].text,
});
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const errors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(site.url);
  return { ctx, page };
};
const login = async (page, name) => {
  await page.goto(`${site.url}#/settings`);
  await page.getByLabel('帳號', { exact: true }).fill(name);
  await page.getByLabel('密碼', { exact: true }).fill('test-only');
  await page.getByRole('button', { name: '登入' }).click();
};
const status = (page, t) => page.locator('#status').getByText(t, { exact: true }).waitFor();
const qty = (page, n) => page.locator('.qty b').getByText(String(n), { exact: true }).waitFor();
const take = (page) => page.getByRole('button', { name: '取出 1 串 測試衛生紙' });
let current;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    console.log(`FAIL ${name}\n${e.stack}\n${await current?.locator('body').innerText()}`);
    process.exitCode = 1;
    throw e;
  }
};

try {
  await step('權限規則：陌生人和沒登入的看不到，家人只能看，jamie 能改', async () => {
    const body = JSON.stringify({ fields: { x: { integerValue: 1 } } });
    const put = (who) => api(who, 'products/rule-test', { method: 'PATCH', body });
    assert.equal(await put('jamie'), 200);
    assert.deepEqual([await put(null), await put('stranger'), await put('family')], [403, 403, 403]);
    for (const col of ['products', 'purchases']) assert.deepEqual([await api(null, col), await api('stranger', col), await api('family', col), await api('jamie', col)], [403, 403, 200, 200]);
    assert.equal(await api('family', 'products/rule-test', { method: 'DELETE' }), 403);
    assert.equal(await api('jamie', 'other/x'), 403);
    assert.equal(await api('jamie', 'products/rule-test', { method: 'DELETE' }), 200);
  });
  const a = await phone();
  const b = await phone();
  const c = await phone();
  current = a.page;
  await step('沒登入：看不到庫存', () => a.page.getByText('家人登入才看得到').waitFor());
  await step('用簡單帳號 jamie 登入：可以修改；新增會上傳', async () => {
    await login(a.page, 'jamie');
    await a.page.getByText('已登入：jamie（可以修改）').waitFor();
    await a.page.getByText('可以，程式已經存在手機裡').waitFor();
    const p = a.page;
    await p.getByRole('link', { name: '庫存' }).click();
    await p.getByRole('button', { name: '掃條碼' }).click();
    await p.getByRole('button', { name: '這個沒有條碼' }).click();
    await p.getByLabel('商品名稱', { exact: true }).fill('測試衛生紙');
    await p.getByLabel('用什麼單位算庫存').selectOption('串');
    for (const [k, v] of [['買了幾個', '5'], ['一串多少錢（元）', '350'], ['裡面幾入', '24'], ['每入的量', '100']]) await p.getByLabel(k, { exact: true }).fill(v);
    await p.getByRole('button', { name: '放進儲藏室' }).click();
    await status(p, '已同步');
  });
  await step('家人帳號：看得到，沒有修改按鈕', async () => {
    current = b.page;
    await login(b.page, 'family');
    await b.page.getByText('已登入：family（只能看）').waitFor();
    await b.page.getByRole('link', { name: '庫存' }).click();
    await qty(b.page, 5);
    assert.equal(await take(b.page).count(), 0);
  });
  await step('不在名單上的帳號：看不到，有說明', async () => {
    current = c.page;
    await login(c.page, 'stranger');
    await c.page.getByText('還沒有看庫存的權限').waitFor();
    await c.page.getByRole('button', { name: '登出' }).click();
    await login(c.page, 'jamie');
    await c.page.getByText('已登入：jamie（可以修改）').waitFor();
    await c.page.getByRole('link', { name: '庫存' }).click();
    await qty(c.page, 5);
  });
  await step('兩支手機都離線各取出一串，連上後變成少兩串，家人即時看到', async () => {
    for (const x of [a, c]) {
      current = x.page;
      await x.ctx.setOffline(true);
      await x.page.reload();
      await take(x.page).click();
      await qty(x.page, 4);
      await status(x.page, '1 筆還沒上傳');
      await x.page.waitForTimeout(500);
      await x.page.reload(); // 整個關掉重開，待上傳的還在
      await qty(x.page, 4);
    }
    for (const x of [a, c]) {
      await x.ctx.setOffline(false);
      current = x.page;
      await status(x.page, '已同步');
    }
    for (const x of [a, c, b]) {
      current = x.page;
      await qty(x.page, 3);
    }
  });
  await step('一支離線搬 1 串到家裡、另一支離線從樓下取出 1 串，連上後樓下 1、家裡 1', async () => {
    for (const x of [a, c]) await x.ctx.setOffline(true);
    current = a.page;
    await a.page.getByRole('link', { name: /測試衛生紙/ }).click();
    await a.page.getByRole('button', { name: '搬 1 串到家裡' }).click();
    await a.page.getByRole('heading', { name: '家裡儲藏室 1 串' }).waitFor();
    await a.page.getByRole('link', { name: '庫存', exact: true }).click();
    current = c.page;
    await take(c.page).click();
    await qty(c.page, 2);
    for (const x of [a, c]) {
      await x.ctx.setOffline(false);
      current = x.page;
      await status(x.page, '已同步');
    }
    for (const x of [a, c, b]) {
      current = x.page;
      await qty(x.page, 2);
      await x.page.getByText('樓下 1、家裡 1').waitFor();
    }
  });
  await step('登出後看不到庫存', async () => {
    current = a.page;
    await a.page.goto(`${site.url}#/settings`);
    await a.page.getByRole('button', { name: '登出' }).click();
    await a.page.getByRole('link', { name: '庫存' }).click();
    await a.page.getByText('家人登入才看得到').waitFor();
    assert.equal(await a.page.getByText('測試衛生紙').count(), 0);
  });
  await step('沒有程式錯誤', async () => assert.deepEqual(errors, []));
} catch { /* 已經印出來了 */ } finally {
  await browser.close();
  site.close();
}
