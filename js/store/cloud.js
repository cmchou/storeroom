// 雲端資料庫：Firebase Firestore。
//
// 離線怎麼運作：
// - 讀過的資料和還沒送出的修改都存在手機的 IndexedDB，關掉再開也還在。
// - 寫入不等網路，畫面馬上更新；有網路時依順序自動送出。
// - 庫存加減送的是「加 1／減 1」而不是「改成 3」，所以兩支手機都離線各拿一串，同步後會少兩串，不會互相蓋掉。
import {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged,
  signInWithEmailAndPassword, signOut as fbSignOut, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, writeBatch, increment, waitForPendingWrites, enableNetwork, disableNetwork,
} from '../../vendor/firebase.js';

const AUTH_HOSTS = ['identitytoolkit.googleapis.com', 'securetoken.googleapis.com'];
const AUTH_TIMEOUT = 3000;
const BATCH_LIMIT = 400;
// Firebase 的帳號一定要長得像 email。家人只要打簡單的帳號，這裡自動補上後面這段（.example 是保留網域，不會是任何人的信箱）
const ACCOUNT_DOMAIN = '@home.example';
const toEmail = (name) => {
  const s = name.trim().toLowerCase();
  return s.includes('@') ? s : s + ACCOUNT_DOMAIN;
};
const toName = (email) => (email.endsWith(ACCOUNT_DOMAIN) ? email.slice(0, -ACCOUNT_DOMAIN.length) : email);
const ROLE = 'storeroom.editor'; // 記住這支手機上能修改的帳號，離線打開時才知道要不要顯示修改按鈕

/**
 * 地下室常見「有一格訊號但其實不通」。Firebase 開啟時會先向伺服器確認登入，遇到這種網路可能卡上一分鐘，
 * 這段時間不能編輯。這裡把開啟時確認登入的等待上限設成 3 秒，逾時就當成離線，沿用手機裡記住的登入。
 * 開啟完成後就恢復正常，按「登入」時網路慢一點也不會被切斷。
 */
function limitAuthWait() {
  let active = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    let host = '';
    try {
      host = new URL(url, location.href).hostname;
    } catch { /* 不是網址就照原本的走 */ }
    if (!active || !AUTH_HOSTS.includes(host)) return realFetch(input, init);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), AUTH_TIMEOUT);
    init.signal?.addEventListener('abort', () => ctl.abort());
    return realFetch(input, { ...init, signal: ctl.signal }).finally(() => clearTimeout(timer));
  };
  return () => { active = false; };
}

function canUseIndexedDb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('storeroom.probe');
      req.onsuccess = () => {
        req.result.close();
        resolve(true);
      };
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

const AUTH_ERRORS = {
  'auth/invalid-credential': '帳號或密碼不對',
  'auth/wrong-password': '帳號或密碼不對',
  'auth/user-not-found': '帳號或密碼不對',
  'auth/invalid-email': '帳號只能用英文和數字',
  'auth/user-disabled': '這個帳號已經被停用',
  'auth/too-many-requests': '試太多次了，等幾分鐘再試',
  'auth/network-request-failed': '現在連不上網路。登入需要網路；在有網路的地方登入一次之後，到地下室就不用再登入',
  'auth/operation-not-allowed': 'Firebase 還沒打開 Email/Password 登入（見設定說明第 3 步）',
};

export async function createCloudStore(config) {
  const restoreAuthWait = limitAuthWait();
  const offlineOk = await canUseIndexedDb();
  const app = initializeApp(config);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  auth.authStateReady().then(restoreAuthWait);
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });

  const subs = new Set();
  const st = {
    mode: 'cloud', ready: false, needLogin: false, canEdit: false, user: null, online: false, pending: 0, error: '', offlineOk, products: [], purchases: [],
  };
  const parts = {
    products: { ready: false, pending: 0, fromCache: true },
    purchases: { ready: false, pending: 0, fromCache: true },
  };
  let authKnown = false;
  let unsent = false; // 有刪除之類、從文件上看不出來的待送修改

  const emit = () => {
    const all = Object.values(parts);
    st.needLogin = authKnown && !st.user;
    st.ready = st.needLogin || (authKnown && all.every((p) => p.ready));
    st.online = all.every((p) => !p.fromCache);
    st.pending = Math.max(all.reduce((s, p) => s + p.pending, 0), unsent ? 1 : 0);
    const snap = { ...st };
    subs.forEach((fn) => fn(snap));
  };
  const watchUnsent = () => {
    unsent = true;
    waitForPendingWrites(db).then(
      () => {
        unsent = false;
        emit();
      },
      () => {}, // 換帳號時會中斷，下一次寫入會重新等
    );
  };

  const explain = (e) => {
    if (e?.code === 'permission-denied') return `雲端不接受這次修改：帳號「${st.user?.name}」不在可以修改的名單裡（見設定說明第 5 步）`;
    return `雲端發生問題：${e?.message || e}`;
  };

  let unsubs = [];
  /** 登入之後才開始讀資料；登出或換帳號時全部停掉、清空畫面 */
  const listen = (user) => {
    unsubs.forEach((stop) => stop());
    unsubs = [];
    for (const col of Object.keys(parts)) {
      st[col] = [];
      parts[col] = { ready: false, pending: 0, fromCache: true };
    }
    if (!user) return;
    for (const col of Object.keys(parts)) {
      unsubs.push(onSnapshot(
        collection(db, col),
        { includeMetadataChanges: true },
        (snap) => {
          st[col] = snap.docs.map((d) => ({ ...d.data({ serverTimestamps: 'none' }), id: d.id }));
          parts[col] = {
            ready: true,
            pending: snap.docs.filter((d) => d.metadata.hasPendingWrites).length,
            fromCache: snap.metadata.fromCache,
          };
          emit();
        },
        (e) => {
          // 雲端說不能看，就連手機裡存的也不要再顯示
          if (e?.code === 'permission-denied') st[col] = [];
          parts[col] = { ready: true, pending: 0, fromCache: true };
          st.error = e?.code === 'permission-denied'
            ? `帳號「${st.user?.name}」還沒有看庫存的權限，請檢查 Firestore 規則（見設定說明第 5 步）`
            : explain(e);
          emit();
        },
      ));
    }
    // 能不能修改由 firestore.rules 決定：讀得到 access/editor 的帳號就能修改（這份文件不需要真的存在）
    const setRole = (ok) => {
      st.canEdit = ok;
      if (ok) localStorage.setItem(ROLE, user.uid);
      else localStorage.removeItem(ROLE);
      emit();
    };
    unsubs.push(onSnapshot(
      doc(db, 'access', 'editor'),
      { includeMetadataChanges: true },
      (snap) => !snap.metadata.fromCache && setRole(true),
      (e) => e?.code === 'permission-denied' && setRole(false),
    ));
  };

  onAuthStateChanged(auth, (user) => {
    authKnown = true;
    st.user = user ? { email: user.email, name: toName(user.email) } : null;
    st.canEdit = !!user && localStorage.getItem(ROLE) === user.uid;
    st.error = '';
    listen(user);
    watchUnsent();
    emit();
  });

  // 從樓下回來、重新打開畫面時，不等 Firebase 自己的重試間隔，馬上重新連線把修改送出去
  const reconnect = async () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine || st.online || !st.user) return;
    await disableNetwork(db);
    await enableNetwork(db);
  };
  addEventListener('online', reconnect);
  document.addEventListener('visibilitychange', reconnect);
  addEventListener('pageshow', (e) => e.persisted && reconnect());

  return {
    getState: () => ({ ...st }),
    subscribe(fn) {
      subs.add(fn);
      fn({ ...st });
      return () => subs.delete(fn);
    },
    /** 不等網路。離線時 commit() 的 promise 要等到連線才會完成，所以這裡不能 await */
    write(ops) {
      if (!st.canEdit) throw new Error(st.user ? '這個帳號只能看，不能修改' : '登入之後才能修改');
      st.error = '';
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        for (const op of ops.slice(i, i + BATCH_LIMIT)) {
          if (op.type === 'set') {
            const { id, ...data } = op.doc;
            batch.set(doc(db, op.col, id), data);
          } else if (op.type === 'inc') batch.update(doc(db, op.col, op.id), Object.fromEntries(Object.entries(op.by).map(([k, n]) => [k, increment(n)])));
          else batch.delete(doc(db, op.col, op.id));
        }
        batch.commit().catch((e) => {
          st.error = explain(e);
          emit();
        });
      }
      watchUnsent();
      emit();
    },
    async signIn(name, password) {
      try {
        await signInWithEmailAndPassword(auth, toEmail(name), password);
        st.error = '';
      } catch (e) {
        throw new Error(AUTH_ERRORS[e?.code] || `登入失敗：${e?.message || e}`);
      }
    },
    /** 還沒送出的修改綁在登入的帳號上，沒送完就登出會卡住，所以先擋下 */
    async signOut() {
      if (st.pending) throw new Error('還有修改沒上傳，先連上網路等它同步完再登出');
      await fbSignOut(auth);
    },
  };
}
