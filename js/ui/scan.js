import { h, icon, openSheet } from './dom.js';
import { barcodeProblem, normalizeBarcode } from '../core/barcode.js';

/** 打開掃描畫面。回傳 { code }（code 可能是空字串＝沒有條碼），關掉則回傳 null */
export function scan({ notice = '', allowNoBarcode = true } = {}) {
  return new Promise((resolve) => {
    let result = null;
    let camera = null;
    let closed = false;
    const video = h('video', { playsinline: true, muted: true, autoplay: true });
    video.muted = true;
    const status = h('p', { class: 'scan-status', role: 'status' }, '正在打開鏡頭…');
    const torch = h('button', { class: 'btn btn-dark', type: 'button', hidden: true, 'aria-pressed': 'false' }, icon('torch'), '手電筒');
    const view = h('div', { class: 'scan-view' }, video, h('div', { class: 'scan-frame' }), status, torch);

    const input = h('input', { id: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '例如 4710000000000' });
    const problem = h('p', { class: 'field-error', role: 'alert' });
    let warned = '';
    const manual = h('form', { class: 'scan-manual', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      const code = normalizeBarcode(input.value);
      const p = barcodeProblem(input.value);
      // 檢查碼不對只提醒一次；有些店內自編條碼本來就不符合，再按一次就照用
      if (p && !(p.includes('檢查碼') && warned === code)) {
        problem.textContent = p.includes('檢查碼') ? `${p}。確定沒錯就再按一次` : p;
        warned = code;
        return;
      }
      done(code);
    } }, h('label', { for: 'code' }, '或自己輸入條碼'), h('div', { class: 'inline' }, input, h('button', { class: 'btn' }, '確定')), problem);

    const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: async () => {
      if (!file.files[0]) return;
      status.textContent = '正在辨識照片…';
      const { decodeFile } = await import('../scanner.js');
      const code = await decodeFile(file.files[0]).catch(() => '');
      file.value = '';
      if (code) done(code);
      else status.textContent = '照片裡找不到條碼，靠近一點、讓條碼清楚再拍一次';
    } });
    const others = h('div', { class: 'scan-others' },
      h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, '改用拍照'),
      allowNoBarcode && h('button', { class: 'btn', type: 'button', onclick: () => done('') }, '這個沒有條碼'), file);

    const sheet = openSheet({
      title: '掃條碼',
      cls: 'scan',
      body: h('div', { class: 'scan-body' }, notice && h('p', { class: 'scan-notice', role: 'status' }, notice), view, manual, others),
      onClose: () => {
        closed = true;
        camera?.stop();
        resolve(result);
      },
    });
    const done = (code) => {
      result = { code };
      navigator.vibrate?.(60);
      sheet.close();
    };

    (async () => {
      try {
        const { startCamera } = await import('../scanner.js');
        const c = await startCamera(video, done);
        if (closed) return c.stop();
        camera = c;
        status.textContent = '把條碼放進框裡，離鏡頭大約一個手掌';
        if (c.hasTorch) {
          torch.hidden = false;
          let on = false;
          torch.onclick = () => {
            on = !on;
            c.setTorch(on).catch(() => {});
            torch.setAttribute('aria-pressed', on);
          };
        }
      } catch (e) {
        view.classList.add('no-camera');
        status.textContent = e.name === 'Error' || e.constructor.name === 'CameraError' ? e.message : '鏡頭打不開，可以改用拍照或自己輸入條碼';
        if (!status.textContent) status.textContent = '鏡頭打不開，可以改用拍照或自己輸入條碼';
      }
    })();
  });
}
