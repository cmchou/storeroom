// 列出要存進手機的檔案，並用內容算出版本號，寫進 sw.js。
// 加上 --check 只檢查有沒有忘了跑。
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const roots = ['index.html', 'manifest.webmanifest', 'config.js', 'css', 'js', 'fonts', 'icons', 'vendor'];
const skip = /\.txt$|\/\./;
const files = [];
for (const r of roots) {
  if (r.includes('.')) files.push(r);
  else for (const f of await readdir(r, { recursive: true, withFileTypes: true })) if (f.isFile()) files.push(`${f.parentPath}/${f.name}`);
}
const list = files.filter((f) => !skip.test(f)).sort();
const old = await readFile('sw.js', 'utf8');
const body = old.replace(/const VERSION = .*;/, "const VERSION = '';").replace(/const FILES = \[[^\]]*\];/, 'const FILES = [];');
const hash = createHash('sha256').update(body);
for (const f of list) if (f !== 'config.js') hash.update(f).update(await readFile(f)); // config.js 自己會更新，不影響版本
const version = hash.digest('hex').slice(0, 10);
const next = body.replace("const VERSION = '';", `const VERSION = '${version}';`).replace('const FILES = [];', `const FILES = ${JSON.stringify(list, null, 2)};`);
if (process.argv.includes('--check')) {
  if (next !== old) {
    console.error('sw.js 不是最新的，請跑 npm run stamp');
    process.exit(1);
  }
  console.log(`版本 ${version}，沒問題`);
} else {
  await writeFile('sw.js', next);
  console.log(`版本 ${version}，${list.length} 個檔案`);
}
