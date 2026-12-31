// 還沒設定雲端時用的資料庫：存在這支手機的瀏覽器裡。
const KEY = 'storeroom.v1';
const empty = () => ({ products: [], purchases: [] });

export function readLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    return d && Array.isArray(d.products) && Array.isArray(d.purchases) ? d : empty();
  } catch {
    return empty();
  }
}

export function createLocalStore() {
  let data = readLocal();
  const subs = new Set();
  const state = () => ({
    mode: 'local', ready: true, canEdit: true, user: null, online: navigator.onLine, pending: 0, error: '', offlineOk: true, ...data,
  });
  const emit = () => subs.forEach((fn) => fn(state()));
  addEventListener('storage', (e) => {
    if (e.key === KEY) {
      data = readLocal();
      emit();
    }
  });

  return {
    getState: state,
    subscribe(fn) {
      subs.add(fn);
      fn(state());
      return () => subs.delete(fn);
    },
    write(ops) {
      const next = { products: [...data.products], purchases: [...data.purchases] };
      for (const op of ops) {
        const list = next[op.col];
        const id = op.type === 'set' ? op.doc.id : op.id;
        const i = list.findIndex((d) => d.id === id);
        if (op.type === 'set') i < 0 ? list.push(op.doc) : (list[i] = op.doc);
        else if (i < 0) continue;
        else if (op.type === 'delete') list.splice(i, 1);
        else {
          const added = Object.entries(op.by).map(([k, n]) => [k, (list[i][k] || 0) + n]);
          list[i] = { ...list[i], ...Object.fromEntries(added) };
        }
      }
      localStorage.setItem(KEY, JSON.stringify(next)); // 存不進去會丟錯，畫面就不會假裝成功
      data = next;
      emit();
    },
    async signIn() {
      throw new Error('還沒設定雲端資料庫');
    },
    async signOut() {},
  };
}
