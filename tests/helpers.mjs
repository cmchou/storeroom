import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
export const OUT = 'tests/output';

/** 簡單的靜態網站，掛在 /storeroom/ 底下，跟 GitHub Pages 的路徑一樣。overrides 可以替換檔案內容 */
export async function serve(overrides = {}) {
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith('/storeroom/')) return res.writeHead(404).end();
    path = path.slice('/storeroom/'.length) || 'index.html';
    try {
      const body = overrides[path] ?? (await readFile(join('.', normalize(path))));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://localhost:${server.address().port}/storeroom/`, overrides, close: () => server.close() };
}

/** 畫一張 EAN-13，稍微歪、有背景，做成假鏡頭影片 */
export async function barcodeVideo(digits) {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const inv = (s) => s.replace(/./g, (c) => (c === '1' ? '0' : '1'));
  const rev = (s) => [...s].reverse().join('');
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += PAR[digits[0]][i - 1] === 'L' ? L[digits[i]] : rev(inv(L[digits[i]]));
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += inv(L[digits[i]]);
  bits += '101';
  const W = 1280;
  const H = 720;
  const mod = 5;
  const px = Buffer.alloc(W * H * 3, 150);
  const w = bits.length * mod;
  const rad = (4 * Math.PI) / 180;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - W / 2;
      const dy = y - H / 2;
      const u = dx * Math.cos(rad) + dy * Math.sin(rad) + w / 2;
      const v = -dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(v) < 110 && u > -60 && u < w + 60) {
        const on = Math.abs(v) < 90 && u >= 0 && u < w && bits[Math.floor(u / mod)] === '1';
        px.fill(on ? 30 : 235, (y * W + x) * 3, (y * W + x) * 3 + 3);
      }
    }
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(`${OUT}/${digits}.ppm`, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), px]));
  const file = `${process.cwd()}/${OUT}/${digits}.y4m`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', `${OUT}/${digits}.ppm`, '-vf', 'gblur=sigma=1', '-t', '0.5', '-r', '10', '-pix_fmt', 'yuv420p', file]);
  return file;
}
