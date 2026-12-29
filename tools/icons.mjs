// 由 tools/icon.svg 產生主畫面圖示
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
const svg = await readFile('tools/icon.svg', 'utf8');
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
for (const n of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>${svg}`);
  await p.screenshot({ path: `icons/icon-${n}.png` });
}
await b.close();
