// 雲端資料庫設定。
// 還沒設定時保持 null：程式可以直接用，但資料只存在這支手機。
// 設定步驟見 docs/雲端設定.md。把 Firebase 給你的 firebaseConfig 貼在下面取代 null，例如：
//
// export const firebaseConfig = {
//   apiKey: "AIza...",
//   authDomain: "storeroom-xxxx.firebaseapp.com",
//   projectId: "storeroom-xxxx",
//   appId: "1:123:web:abc",
// };
//
// 這段設定本來就會公開在網頁裡，不是密碼。誰能修改資料，是由 firestore.rules 決定的。
export const firebaseConfig = null;
