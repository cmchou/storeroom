// 條碼掃描引擎：開鏡頭、找條碼。畫面在 ui/scan.js。
// 改成手機 App 時，只要換掉這個檔案，改用手機原生的掃描功能。
import { readBarcodes, prepareZXingModule } from '../vendor/zxing.js';
import { normalizeBarcode } from './core/barcode.js';

const wasmUrl = new URL('../vendor/zxing_reader.wasm', import.meta.url).href;
prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });

const OPTIONS = {
  formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF14', 'Code128'],
  tryHarder: true,
  tryRotate: true,
  tryInvert: false,
  maxNumberOfSymbols: 4,
};
const MAX_WIDTH = 1280;

/** 畫面裡有好幾個條碼時，取最靠近中央的 */
function pickCenter(results, w, h) {
  const dist = (r) => {
    const { topLeft: a, bottomRight: b } = r.position;
    return Math.hypot((a.x + b.x) / 2 - w / 2, (a.y + b.y) / 2 - h / 2);
  };
  const ok = results.filter((r) => r.isValid !== false && r.text);
  return ok.length ? ok.reduce((m, r) => (dist(r) < dist(m) ? r : m)).text : '';
}

export async function decodeFile(file) {
  const results = await readBarcodes(file, OPTIONS);
  const hit = results.find((r) => r.isValid !== false && r.text);
  return hit ? normalizeBarcode(hit.text) : '';
}

export class CameraError extends Error {}

/** 開始掃描。連續兩次讀到同一個條碼才算數，避免晃動時讀錯。 */
export async function startCamera(video, onCode) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraError('這個瀏覽器不能開鏡頭。如果是從 LINE 或 Facebook 裡面打開的，請改用 Safari 或 Chrome 開');
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (e) {
    if (e?.name === 'NotAllowedError') throw new CameraError('沒有鏡頭的使用權限。到手機設定把這個網站的「相機」改成允許，再試一次');
    if (e?.name === 'NotFoundError') throw new CameraError('找不到鏡頭');
    throw new CameraError('鏡頭打不開，可能正被其他程式使用');
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities?.() || {};
  // 新款 iPhone 太近會對不到焦；放大 2 倍，可以離遠一點掃
  if (caps.zoom?.max >= 2) track.applyConstraints({ advanced: [{ zoom: 2 }] }).catch(() => {});

  let running = true;
  let last = '';
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const tick = async () => {
    if (!running) return;
    if (video.readyState >= 2 && video.videoWidth) {
      // 只看中間那一帶，跟畫面上的框一致，也比較快
      const sw = video.videoWidth;
      const sh = Math.round(video.videoHeight * 0.6);
      const k = Math.min(1, MAX_WIDTH / sw);
      canvas.width = Math.round(sw * k);
      canvas.height = Math.round(sh * k);
      ctx.drawImage(video, 0, (video.videoHeight - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      try {
        const results = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), OPTIONS);
        const text = pickCenter(results, canvas.width, canvas.height);
        if (running && text && text === last) {
          running = false;
          onCode(normalizeBarcode(text));
          return;
        }
        if (text) last = text;
      } catch (e) {
        console.error('decode', e);
      }
    }
    setTimeout(tick, 60);
  };
  tick();

  return {
    hasTorch: !!caps.torch,
    setTorch: (on) => track.applyConstraints({ advanced: [{ torch: on }] }),
    stop() {
      running = false;
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}
