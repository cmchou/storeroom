import { firebaseConfig } from '../../config.js';
import { createLocalStore, readLocal } from './local.js';

const MOVED = 'storeroom.movedToCloud';

export async function createStore() {
  if (!firebaseConfig) return createLocalStore();
  const { createCloudStore } = await import('./cloud.js');
  return createCloudStore(firebaseConfig);
}

/** 設定雲端之前存在這支手機、還沒搬上去的資料 */
export function dataToMove() {
  if (!firebaseConfig || localStorage.getItem(MOVED)) return null;
  const d = readLocal();
  return d.products.length ? d : null;
}
export const markMoved = () => localStorage.setItem(MOVED, new Date().toISOString());
