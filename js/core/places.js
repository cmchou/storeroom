// 放在哪個儲藏室、屬於哪一類。純資料和計算，不碰畫面。

/**
 * 兩個儲藏室。每筆購買紀錄用兩個欄位分開記剩下幾個，
 * 所以「搬 1 個上樓」只是一邊減 1、另一邊加 1，價格紀錄不會變成兩筆，離線同步也不會互相蓋掉。
 * remaining 是最早就有的欄位，分儲藏室之前登記的東西都算在樓下。
 */
export const PLACES = {
  down: { name: '樓下儲藏室', short: '樓下', field: 'remaining' },
  home: { name: '家裡儲藏室', short: '家裡', field: 'remainingHome' },
};
export const PLACE_IDS = Object.keys(PLACES);
export const otherPlace = (place) => (place === 'down' ? 'home' : 'down');
export const leftIn = (purchase, place) => purchase[PLACES[place].field] || 0;

/** 分類。note 是買之前給自己的提醒 */
export const CATEGORIES = {
  supply: { name: '消耗品', note: '幾乎不會過期，早晚用得完，多買沒關係' },
  clean: { name: '清潔洗沐', note: '放得久，但還是會過期，夠用就好' },
  food: { name: '食品飲料', note: '會過期，買之前先看還有多少' },
  health: { name: '藥品保健', note: '會過期，買之前先看還有多少' },
  other: { name: '其他', note: '' },
};
// 由上往下比對，先中先贏：「濕紙巾」要算清潔、「酒精」不能算食品
const GUESS = [
  ['health', /維他命|維生素|魚油|益生菌|葉黃素|膠囊|感冒|止痛|藥|保健|鈣片|ok繃|酒精/],
  ['clean', /洗髮|洗面|沐浴|洗手|洗衣|洗碗|洗潔|洗沐|柔軟精|衣物|漂白|清潔|肥皂|香皂|牙膏|漱口|潤髮|護髮|乳液|防曬|濕紙巾|濕巾/],
  ['supply', /衛生紙|面紙|紙巾|廚房紙|垃圾袋|保鮮膜|保鮮袋|鋁箔|烘焙紙|夾鏈袋|電池|口罩|棉花棒|抹布|菜瓜布|燈泡|牙線|牙刷|刀片|尿布|衛生棉|手套|紙杯|紙盤|吸管|膠帶/],
  ['food', /米|麵|油|醬|醋|鹽|糖|茶|咖啡|奶|豆|罐頭|餅|巧克力|礦泉水|氣泡水|飲用水|果汁|飲料|可樂|啤酒|紅酒|零食|堅果|燕麥|麥片|調味|湯/],
];
/** 從名稱猜分類；猜不到回傳空字串 */
export const guessCategory = (name = '') => GUESS.find(([, re]) => re.test(name.toLowerCase()))?.[0] || '';
/** 沒選過分類的舊商品，用名稱猜；猜不到就算其他 */
export const categoryOf = (product) => (CATEGORIES[product.category] ? product.category : guessCategory(product.name) || 'other');
