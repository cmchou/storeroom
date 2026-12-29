// 把用到的第三方套件打包進 vendor/，這樣程式不靠任何 CDN，沒網路也能開。
// 只有要升級套件時才需要跑：npm install && npm run vendor
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

await mkdir('vendor', { recursive: true });
await mkdir('fonts', { recursive: true });
const common = { bundle: true, format: 'esm', minify: true, target: ['safari15.4', 'chrome100'], legalComments: 'none' };
const entry = (contents) => ({ stdin: { contents, resolveDir: process.cwd() } });

await build({
  ...common,
  ...entry(`
    export { initializeApp } from 'firebase/app';
    export { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
    export { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, writeBatch, increment, waitForPendingWrites, enableNetwork, disableNetwork } from 'firebase/firestore';
  `),
  outfile: 'vendor/firebase.js',
});
await build({
  ...common,
  ...entry(`export { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';`),
  outfile: 'vendor/zxing.js',
});
await copyFile('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'vendor/zxing_reader.wasm');
for (const w of [600, 700]) {
  await copyFile(`node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-${w}-normal.woff2`, `fonts/barlow-condensed-${w}.woff2`);
}
const v = async (n) => {
  const { version, license } = JSON.parse(await readFile(`node_modules/${n}/package.json`, 'utf8'));
  return `${n}@${version} (${license})`;
};
await writeFile('vendor/VERSIONS.txt', `${(await Promise.all(['firebase', 'zxing-wasm', '@fontsource/barlow-condensed'].map(v))).join('\n')}\n`);
// 授權條款跟著程式一起放
await mkdir('vendor/licenses', { recursive: true });
for (const n of ['firebase', '@firebase/firestore', 'zxing-wasm', '@fontsource/barlow-condensed']) {
  const f = (await readdir(`node_modules/${n}`)).find((x) => /^licen[sc]e/i.test(x));
  if (f) await copyFile(`node_modules/${n}/${f}`, `vendor/licenses/${n.replace(/[@/]/g, '_')}.txt`);
}
console.log('vendor 完成');
