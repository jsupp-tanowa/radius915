/* Firebase */
const firebaseConfig = {
  apiKey: "AIzaSyCT8IjSyBtHPAGKe7U5RA9yzeRmXmOI844",
  authDomain: "supportanowa.firebaseapp.com",
  projectId: "supportanowa",
  storageBucket: "supportanowa.firebasestorage.app",
  messagingSenderId: "125051593932",
  appId: "1:125051593932:web:1b3b0b87a5aac877698e69",
  measurementId: "G-J7HPC8G6RB"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
/* ── 運営者自身のアクセスの計測除外（?ga=off / ?ga=on） ──
   運営者の確認作業が分析データに混ざらないよう、ブラウザごとに計測を止められる。
   ・ https://supportanowa.web.app/?ga=off を開くと、そのブラウザの計測を停止（localStorageに記録）
   ・ ?ga=on で再開
   ・ 停止中は firebase.analytics() 自体を初期化しないため、page_view などの自動イベントも送信されない
   ※ブラウザ／アプリごとに必要（Safari・Chrome・Xアプリ内ブラウザ・PCなど）。
   ※Safariは、そのサイトを7日間操作しないと記録が消えることがある。 */
const GA_OPTOUT_KEY = "supportanowa_ga_optout";
let analyticsOptedOut = false;
let gaOptOutNotice = null; // 切り替えをお知らせするメッセージ（ローディングが閉じたあとにトースト表示）

(function applyAnalyticsOptOut() {
  let params = null;
  let ga = null;
  try {
    params = new URLSearchParams(location.search);
    ga = params.get("ga");
  } catch (e) { /* 取得できない場合は通常どおり計測する */ }

  const readOptOut = () => {
    try { return localStorage.getItem(GA_OPTOUT_KEY) === "1"; } catch (e) { return false; }
  };
  const writeOptOut = on => {
    try {
      if (on) localStorage.setItem(GA_OPTOUT_KEY, "1");
      else localStorage.removeItem(GA_OPTOUT_KEY);
      return true;
    } catch (e) { return false; }
  };

  if (ga === "off") {
    const saved = writeOptOut(true);
    analyticsOptedOut = true; // 保存できなくても、今回の閲覧は計測しない
    gaOptOutNotice = saved
      ? "このブラウザからのアクセスは、計測しないようにしました。"
      : "このブラウザでは設定を保存できないため、今回の閲覧のみ計測しません。";
  } else if (ga === "on") {
    writeOptOut(false);
    analyticsOptedOut = false;
    gaOptOutNotice = "このブラウザの計測を再開しました。";
  } else {
    analyticsOptedOut = readOptOut();
  }

  // URLから ga パラメータだけを取り除く（shop や utm_* などは残す）
  if (params && (ga === "off" || ga === "on")) {
    try {
      params.delete("ga");
      const qs = params.toString();
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
    } catch (e) { /* URLの更新に失敗しても動作には影響させない */ }
  }
})();

// ① Google Analytics（GA4）計測を有効化（計測除外中は初期化しない）
const analytics = analyticsOptedOut ? null : firebase.analytics();

/* ── GA4 カスタムイベント送信 ──
   ・ローカル確認(localhost)では送信せずコンソールに出力し、本番の計測を汚さない
   ・広告ブロッカー等で計測が使えなくても、アプリの動作に影響させない
   ・文字列パラメータはGA4の上限(100文字)に切り詰める */
function trackEvent(name, params) {
  if (analyticsOptedOut || !analytics) return; // 計測除外中（?ga=off）
  const safe = {};
  Object.keys(params || {}).forEach(k => {
    const v = params[k];
    safe[k] = typeof v === "string" ? v.slice(0, 100) : v;
  });
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    console.debug("[GA4 event]", name, safe);
    return;
  }
  try {
    analytics.logEvent(name, safe);
  } catch (e) { /* 計測の失敗はアプリの動作に影響させない */ }
}

/* ── HTML属性値用エスケープ（alt属性などに店名を入れるため） ── */
function escapeAttr(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/* ── トースト（画面下部の短いお知らせ） ── */
let toastTimer = null;
let toastKind = null; // お知らせの種類（"load_error" など）。種類を指定して消すときに使う
function showToast(message, ms, kind) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  toastKind = kind || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hideToast(), ms || 4000);
}
// kind を指定した場合は、その種類のお知らせが出ているときだけ消す（他のお知らせを巻き込まない）
function hideToast(kind) {
  if (kind && toastKind !== kind) return;
  const el = document.getElementById("toast");
  if (el) el.classList.remove("show");
  toastKind = null;
}

/* ── ローディング画面／読み込み失敗の案内 ──
   Googleマップ自体の読み込み失敗（スクリプト不達・APIキー/リファラ拒否・通信不良）は
   initMap が呼ばれないため、initMap の外で検知して案内する。 */
const LOADING_DEFAULT_TEXT = "店舗情報を読み込み中...";

function hideLoadingOverlay() {
  const overlay = document.getElementById("loadingOverlay");
  // エラー表示中は閉じない（案内を消さないため）
  if (overlay && !overlay.classList.contains("is-error")) {
    overlay.classList.add("hide");
    if (gaOptOutNotice) {
      showToast(gaOptOutNotice, 6000);
      gaOptOutNotice = null;
    }
  }
}

function showLoadError(message, reason) {
  const overlay = document.getElementById("loadingOverlay");
  if (!overlay) return;
  overlay.classList.remove("hide");
  overlay.classList.add("is-error");
  const text = overlay.querySelector(".loading-text");
  if (text) text.textContent = message;
  const retry = document.getElementById("loadingRetryBtn");
  if (retry) retry.style.display = "block";
  trackEvent("load_error", { reason: reason || "unknown" });
}

function resetLoadingOverlay() {
  const overlay = document.getElementById("loadingOverlay");
  if (!overlay || !overlay.classList.contains("is-error")) return;
  overlay.classList.remove("is-error");
  const text = overlay.querySelector(".loading-text");
  if (text) text.textContent = LOADING_DEFAULT_TEXT;
  const retry = document.getElementById("loadingRetryBtn");
  if (retry) retry.style.display = "none";
}

(function setupLoadErrorHandling() {
  const retry = document.getElementById("loadingRetryBtn");
  if (retry) retry.addEventListener("click", () => location.reload());

  // APIキー／リファラ制限などでGoogleマップに拒否された場合にGoogle側から呼ばれる
  window.gm_authFailure = function () {
    showLoadError("地図を表示できませんでした。時間をおいて、もう一度お試しください。", "maps_auth");
  };

  // Googleマップ読み込みが一定時間たっても完了しない場合
  setTimeout(() => {
    if (!window.__mapInitialized) {
      showLoadError("地図の読み込みに時間がかかっています。通信環境をご確認ください。", "maps_timeout");
    }
  }, 15000);
})();

/* ── 区分バッジ（店舗カード見出し上）──
   サポーター歓迎店／一般店舗／スタジアムを、カードを開いた時点で判別できるようにする。 */
function setTypeBadge(kind) {
  const el = document.getElementById("shopTypeBadge");
  if (!el) return;
  const defs = {
    supporter: { label: "サポーター歓迎店", cls: "type-supporter" },
    general:   { label: "一般店舗",         cls: "type-general" },
    stadium:   { label: "スタジアム",       cls: "type-stadium" }
  };
  const d = defs[kind];
  if (!d) { el.style.display = "none"; return; }
  el.className = "shop-type-badge " + d.cls;
  el.innerHTML = `<span class="type-dot"></span>${d.label}`;
  el.style.display = "inline-flex";
}

/* ── URL と開いている店舗カードの同期（店舗への直リンク） ──
   ・店舗カードを開くと、URLが ?shop=<placeid> になる（アドレスバー／共有からリンクを取得できる）
   ・カードを閉じる／スタジアムを開くと、元のURLに戻す
   ・履歴は積まない（replaceState）ので「戻る」操作には影響しない */
function buildShopUrl(placeid) {
  return location.origin + location.pathname + "?shop=" + encodeURIComponent(placeid);
}

function syncUrlToShop(placeid) {
  try {
    // shop 以外のパラメータ（流入計測用の utm_* など）は消さずに残す
    const params = new URLSearchParams(location.search);
    if (placeid) {
      params.set("shop", placeid);
    } else if (params.has("shop")) {
      params.delete("shop");
    } else {
      return;
    }
    const qs = params.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
  } catch (e) { /* URL更新に失敗しても、アプリの動作には影響させない */ }
}

// アクセス時のURLに ?shop= があれば、データ読み込み完了後に該当店舗を開く（openPendingDeepLink）
let pendingDeepLinkShopId = (new URLSearchParams(location.search).get("shop") || "").trim() || null;

/* ── 初回バナー ──
   初めて訪れた人向けの一言説明。閉じる／「くわしく見る」で、次回から表示しない。 */
(function setupIntroBanner() {
  const KEY = "supportanowa_intro_seen";
  const banner = document.getElementById("introBanner");
  if (!banner) return;

  let seen = false;
  try { seen = localStorage.getItem(KEY) === "1"; } catch (e) { /* 読めない場合は表示する */ }
  if (seen) return;

  banner.style.display = "block";

  function dismiss(action) {
    banner.style.display = "none";
    try { localStorage.setItem(KEY, "1"); } catch (e) { /* 保存できない場合は次回も表示される */ }
    trackEvent("intro_banner", { action: action });
  }

  document.getElementById("introCloseBtn").addEventListener("click", () => dismiss("close"));
  document.getElementById("introMoreBtn").addEventListener("click", () => {
    dismiss("help");
    const helpBtn = document.getElementById("helpBtn");
    if (helpBtn) helpBtn.click();
  });
})();

/* ── 使い方画面のお問い合わせリンク（X公式）のクリック計測 ── */
(function setupContactLinkTracking() {
  const link = document.getElementById("helpContactLink");
  if (!link) return;
  link.addEventListener("click", () => trackEvent("outbound_click", { link: "x_account" }));
})();

let map;
let userLocation  = null;
let currentMarker = null;

/* ①絵文字置き換え：Featherアイコン風アウトラインSVG(index.html側のスプライトを参照)を
   インラインで生成するヘルパー。stroke="currentColor" のため呼び出し元の文字色をそのまま継承する。 */
function iconSvg(name, extraClass) {
  const cls = extraClass ? `icon-inline ${extraClass}` : "icon-inline";
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#icon-${name}"></use></svg>`;
}

/* ── 外部リンク（Googleマップ）遷移 ──
   iOSでホーム画面に追加して起動している場合（スタンドアロンモード）は、
   window.open() で新しいウィンドウを作ると、Googleマップアプリへ
   ハンドオフされた後に空白ページ（×ボタンのみ）が残ってしまう。
   そのため、スタンドアロンモード時は現在のウィンドウをそのまま遷移させる。
   通常のブラウザ（PC・Android等）では従来通り新しいタブで開く。 */
function openExternalMapLink(url) {
  const isStandalone = window.navigator.standalone === true;
  if (isStandalone) {
    location.href = url;
  } else {
    window.open(url, "_blank");
  }
}

/* ひらがな↔カタカナ・大文字小文字 */
function toHiragana(str) {
  return str.replace(/[\u30A1-\u30F6]/g, ch =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60));
}
function toKatakana(str) {
  return str.replace(/[\u3041-\u3096]/g, ch =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60));
}
/* 検索用の正規化：全角/半角(NFKC)・大文字小文字・空白の揺れを吸収する */
function normalizeText(str) {
  return String(str).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}
function normalizeKeyword(kw) {
  const base = normalizeText(kw);
  return [base, toHiragana(base), toKatakana(base)];
}
function matchField(field, variants) {
  if (!field) return false;
  const target = normalizeText(field);
  return variants.some(v => v && target.includes(v));
}

/* 都道府県名の検索：先頭一致で、「都・道・府・県」の接尾辞は有無どちらでも可。
   ・「京都」で「東京都」に誤ヒットしない（部分一致だと「東京都」にも含まれてしまうため）
   ・「東京」「東京都」「大阪」「大阪府」など、どちらの書き方でも該当の都道府県にヒットする */
function matchPrefecture(pref, variants) {
  if (!pref) return false;
  const strip = s => s.replace(/[都道府県]$/, "");
  const target = strip(normalizeText(pref));
  return variants.some(v => {
    const k = strip(v);
    return k && target.startsWith(k);
  });
}

/* ── 2点間の距離（km）を計算（haversine公式） ──
   ④「周辺の店舗を表示」の半径フィルタで使用 */
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371; // 地球の半径(km)
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ── 中心座標＋半径(km)から地図の表示範囲(LatLngBounds)を算出 ──
   ②「周辺の店舗を表示」で、stadium.radiusを表示範囲の基準として使用 */
function boundsFromRadius(lat, lng, radiusKm) {
  const latDelta = radiusKm / 111; // 1度 ≈ 111km
  const lngDelta = radiusKm / (111 * Math.cos(lat * Math.PI / 180));
  return new google.maps.LatLngBounds(
    { lat: lat - latDelta, lng: lng - lngDelta },
    { lat: lat + latDelta, lng: lng + lngDelta }
  );
}

/* ── localStorage 保存機能 ── */
const SAVE_KEY = "supportanowa_saved";

function loadSavedData() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return { shops: [], stadiums: [] };
    const parsed = JSON.parse(raw);
    return {
      shops:    Array.isArray(parsed.shops)    ? parsed.shops    : [],
      stadiums: Array.isArray(parsed.stadiums) ? parsed.stadiums : []
    };
  } catch {
    return { shops: [], stadiums: [] };
  }
}

function saveSavedData(data) {
  localStorage.setItem(SAVE_KEY, JSON.stringify(data));
}

function isSaved(type, placeid) {
  const data = loadSavedData();
  return data[type].includes(placeid);
}

function toggleSaved(type, placeid) {
  const data = loadSavedData();
  const idx = data[type].indexOf(placeid);
  if (idx >= 0) {
    data[type].splice(idx, 1);
  } else {
    data[type].push(placeid);
  }
  saveSavedData(data);
  return idx < 0; // true: 保存された / false: 解除された
}

/* 現在地ボタン */
function moveToCurrentLocation() {
  if (!navigator.geolocation) { alert("位置情報が使えません"); return; }
  navigator.geolocation.getCurrentPosition(
    pos => {
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      userLocation = p;
      trackEvent("locate", { result: "success" });
      map.setCenter(p);
      map.setZoom(11);
      if (currentMarker) currentMarker.setMap(null);
      currentMarker = new google.maps.Marker({
        position: p, map, title: "現在地",
        icon: "http://maps.google.com/mapfiles/ms/micons/yellow-dot.png"
      });
      // ①現在地取得時に出発地を自動セット
      setOrigin({ lat: p.lat, lng: p.lng, name: "現在地" });
    },
    err => {
      trackEvent("locate", { result: err.code === err.PERMISSION_DENIED ? "denied" : "error" });
      if (err.code === err.PERMISSION_DENIED) {
        alert("位置情報の利用が許可されていません。\nブラウザ（端末）の設定で許可すると利用できます。");
      } else {
        alert("位置情報を取得できませんでした。電波の良い場所でもう一度お試しください。");
      }
    },
    { timeout: 10000, maximumAge: 60000 }
  );
}

/* 地図初期化 */
window.initMap = function () {

  window.__mapInitialized = true;
  resetLoadingOverlay(); // 遅れて読み込めた場合は、読み込み失敗の案内を解除

  map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: 34.7284, lng: 135.4814 },
    zoom: 11,
    mapTypeControl:    false,
    // ①Google純正のズームコントロールには頼らず、独自の.zoom-control-areaに
    //   置き換えるため、ズーム関連オプションは全てfalseに統一する
    zoomControl:       false,
    streetViewControl: false,
    fullscreenControl: false,
    panControl:        false,
    rotateControl:     false
  });

  // ①独自ズームボタン(＋/－)にmap.setZoom(±1)を紐付け。
  //   ボタン自体はCSSの@media (pointer: coarse)でタッチ端末では非表示になる
  document.getElementById("zoomInBtn").addEventListener("click", () => {
    map.setZoom(map.getZoom() + 1);
  });
  document.getElementById("zoomOutBtn").addEventListener("click", () => {
    map.setZoom(map.getZoom() - 1);
  });

  let allShops       = [];
  let allStadiums    = [];
  let shopMarkers    = [];
  let stadiumMarkers = [];
  let showGeneral    = true;
  let showStadiums   = true;

  /* ── ①② 出発地管理 ── */
  let originData = null; // { lat, lng, name }

  const setOriginChk = document.getElementById("setOriginChk");

  // 出発地をセット（現在地取得時などに外部から呼ぶ）
  window.setOrigin = function(data) {
    originData = data;
    if (setOriginChk) setOriginChk.checked = true;
  };

  // チェックボックスON→出発地セット、OFF→クリア
  setOriginChk.addEventListener("change", () => {
    if (setOriginChk.checked && currentDestination) {
      originData = {
        lat:     currentDestination.lat,
        lng:     currentDestination.lng,
        name:    currentDestination.name,
        type:    currentDestination.type,    // ④ スタジアム判定用
        placeid: currentDestination.placeid  // ④ 「出発地自身の再検索」判定用
      };
    } else {
      originData = null;
    }
    // ① 出発地の変更によって「出発地＝目的地」の状態が変わるため、
    //    経路検索ボタンの有効/無効を再判定する
    updateRouteTabState();
  });

  /* ── 経路検索先 ── */
  let currentDestination = null; // { type: 'shop'|'stadium', placeid, name, lat, lng }

  /* ── 保存ボタン ── */
  const saveToggleBtn = document.getElementById("saveToggleBtn");

  function updateSaveBtnDisplay() {
    if (!currentDestination) return;
    const saved = isSaved(currentDestination.type, currentDestination.placeid);
    saveToggleBtn.querySelector(".save-toggle-label").textContent = saved ? "保存済み" : "保存";
    saveToggleBtn.querySelector(".save-star-icon").classList.toggle("icon-star-filled", saved);
    saveToggleBtn.classList.toggle("saved", saved);
  }

  saveToggleBtn.addEventListener("click", () => {
    if (!currentDestination) return;
    const nowSaved = toggleSaved(currentDestination.type, currentDestination.placeid);
    updateSaveBtnDisplay();
    trackEvent("save_place", {
      place_type: currentDestination.kind,
      place_id:   currentDestination.placeid,
      saved:      nowSaved ? 1 : 0
    });
  });

  /* ── カード ── */
  function openCard() {
    resetCardDrag(); // 閉じるアニメーション中に別のカードを開いた場合に備える
    document.getElementById("shopCard").style.display = "flex";
  }
  function closeCard() {
    const card = document.getElementById("shopCard");
    card.style.display = "none";
    resetCardDrag();
    syncUrlToShop(null);
    setGoHereBtnEnabled(false);
    currentDestination = null;
    if (setOriginChk) setOriginChk.checked = false;
  }

  /* ── カードの閉じ方：下方向のスワイプ（×ボタンの代わり） ──
     ・つかめる範囲：カード上端（バー周辺の余白）〜店名の下端。カード本文は、スクロールが一番上のときだけ
     ・閉じる条件：下へ100px以上動かす、または素早く払う（速度0.5px/ms以上・24px以上）。それ未満は元の位置へ戻る
     ・横方向の動き（画像ギャラリーの横スクロール）は、スワイプとして扱わない
     ・PC：店名の部分（上端〜店名の下端）を下へドラッグ、またはEscキー
     ・キーボード：バーにフォーカスして Enter／Space */
  const CARD_CLOSE_DISTANCE = 100;  // px：これ以上動かしたら閉じる
  const CARD_CLOSE_VELOCITY = 0.5;  // px/ms：これ以上の速さで払ったら閉じる
  const CARD_CLOSE_MIN_FLICK = 24;  // px：払いで閉じるときの、最低限の移動量
  const CARD_DRAG_SLOP = 8;         // px：スワイプかどうかを判定するまでの動き

  function resetCardDrag() {
    clearTimeout(cardCloseTimer);
    cardCloseTimer = null;
    cardDragState = null;
    const card = document.getElementById("shopCard");
    card.classList.remove("is-dragging");
    card.style.transform = "";
    card.style.transition = "";
  }

  function setupCardGestures() {
    const card       = document.getElementById("shopCard");
    const header     = card.querySelector(".card-header");
    const scrollArea = card.querySelector(".card-scroll-area");
    const grabber    = document.getElementById("cardGrabber");

    // つかめる範囲か（カード上端〜店名の下端）
    const inGrabZone = clientY => clientY <= header.getBoundingClientRect().bottom;

    function begin(x, y, target, type) {
      if (cardCloseTimer) return false; // 閉じるアニメーション中
      let zone = null;
      if (inGrabZone(y)) zone = "header";
      else if (scrollArea.contains(target)) zone = "body";
      if (!zone) return false;
      cardDragState = {
        zone, type,
        startX: x, startY: y,
        startScrollTop: scrollArea.scrollTop,
        dragging: false, rejected: false,
        samples: [{ y, t: performance.now() }]
      };
      return true;
    }

    function move(x, y, e) {
      const s = cardDragState;
      if (!s || s.rejected) return;
      const dx = x - s.startX;
      const dy = y - s.startY;

      if (!s.dragging) {
        // 横方向（画像ギャラリーの横スクロールなど）・上方向は、スワイプとして扱わない
        if (Math.abs(dx) > CARD_DRAG_SLOP && Math.abs(dx) > Math.abs(dy)) { s.rejected = true; return; }
        if (dy < -CARD_DRAG_SLOP) { s.rejected = true; return; }
        if (dy <= CARD_DRAG_SLOP) return;
        // 下方向に動き始めた。本文は、一番上までスクロールされているときだけスワイプ扱い
        if (s.zone === "body" && (s.startScrollTop > 0 || scrollArea.scrollTop > 0)) { s.rejected = true; return; }
        s.dragging = true;
        card.classList.add("is-dragging");
        card.style.transition = "none"; // ドラッグ中は指に追従させる（標準の .3s のアニメーションを止める）
      }

      if (e.cancelable) e.preventDefault();
      card.style.transform = `translateY(${Math.max(0, dy)}px)`;

      // 速度の計算用に、直近100msの位置だけ保持する
      const now = performance.now();
      s.samples.push({ y, t: now });
      while (s.samples.length > 2 && s.samples[0].t < now - 100) s.samples.shift();
    }

    function springBack() {
      card.classList.remove("is-dragging");
      card.style.transition = "transform .2s ease-out";
      card.style.transform = "translateY(0)";
      clearTimeout(cardCloseTimer);
      cardCloseTimer = setTimeout(() => {
        cardCloseTimer = null;
        card.style.transition = "";
        card.style.transform = "";
      }, 220);
    }

    function animateClose() {
      card.classList.remove("is-dragging");
      card.style.transition = "transform .18s ease-out";
      card.style.transform = `translateY(${card.offsetHeight + 80}px)`;
      clearTimeout(cardCloseTimer);
      cardCloseTimer = setTimeout(() => {
        cardCloseTimer = null;
        closeCard();
      }, 190);
    }

    function end(y, cancelled) {
      const s = cardDragState;
      cardDragState = null;
      if (!s || !s.dragging) return;
      const dy = Math.max(0, y - s.startY);
      // 速さは「指を離した時点」を基準に、直近100msで計算する
      // （素早く動かしたあと、指を止めたまま置いて離した場合は「払い」とみなさない）
      const now = performance.now();
      s.samples.push({ y, t: now });
      while (s.samples.length > 2 && s.samples[0].t < now - 100) s.samples.shift();
      const first = s.samples[0];
      const last  = s.samples[s.samples.length - 1];
      const speed = (last.y - first.y) / Math.max(1, last.t - first.t);
      const shouldClose = !cancelled &&
        (dy >= CARD_CLOSE_DISTANCE || (speed >= CARD_CLOSE_VELOCITY && dy >= CARD_CLOSE_MIN_FLICK));
      if (shouldClose) animateClose(); else springBack();
    }

    // ── タッチ（スマホ・タブレット）：上端〜店名の下端、および本文の先頭（スクロールが一番上のとき） ──
    card.addEventListener("touchstart", e => {
      if (e.touches.length !== 1) { cardDragState = null; return; }
      const t = e.touches[0];
      begin(t.clientX, t.clientY, e.target, "touch");
    }, { passive: true });

    // 縦のスワイプと確定したあとだけ preventDefault するため、passive: false にする
    card.addEventListener("touchmove", e => {
      if (!cardDragState || cardDragState.type !== "touch") return;
      const t = e.touches[0];
      move(t.clientX, t.clientY, e);
    }, { passive: false });

    card.addEventListener("touchend", e => {
      if (!cardDragState || cardDragState.type !== "touch") return;
      end(e.changedTouches[0].clientY, false);
    });

    card.addEventListener("touchcancel", () => {
      if (!cardDragState || cardDragState.type !== "touch") return;
      end(cardDragState.startY, true);
    });

    // ── マウス・ペン（PC）：上端〜店名の下端のみ。本文はテキスト選択や画像の操作と干渉するため対象外 ──
    card.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      if (!inGrabZone(e.clientY)) return;
      if (begin(e.clientX, e.clientY, e.target, "mouse")) {
        try { card.setPointerCapture(e.pointerId); } catch (err) { /* 非対応環境では無視 */ }
      }
    });

    card.addEventListener("pointermove", e => {
      if (!cardDragState || cardDragState.type !== "mouse") return;
      move(e.clientX, e.clientY, e);
    });

    card.addEventListener("pointerup", e => {
      if (!cardDragState || cardDragState.type !== "mouse") return;
      try { card.releasePointerCapture(e.pointerId); } catch (err) { /* 無視 */ }
      end(e.clientY, false);
    });

    card.addEventListener("pointercancel", () => {
      if (!cardDragState || cardDragState.type !== "mouse") return;
      end(cardDragState.startY, true);
    });

    // ── Escキー（PC）：カードが開いているときに閉じる ──
    // 使い方・リスト・お気に入りの画面が前面に出ているときは、背後のカードは閉じない
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape" || e.isComposing) return;
      if (card.style.display === "none") return;
      const overlayOpen = ["helpScreen", "listScreen", "savedScreen"].some(id => {
        const el = document.getElementById(id);
        return el && el.style.display && el.style.display !== "none";
      });
      if (overlayOpen) return;
      closeCard();
    });

    // ── キーボード：バーにフォーカスして Enter／Space ──
    grabber.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        closeCard();
      }
    });
  }

  /* ── 店舗カードの「この周辺のお店」 ──
     直リンクで着地した人が、次のお店へ進むための導線（直リンク経由の人は、平均1〜2件のカードしか見ていないため）。
     ・最寄りのサポーター歓迎店（20km以内）を先頭に、続けて5km以内の店を近い順に、合計で最大5件
     ・公開中の店舗が対象。一般店舗のチップがOFFでも、タップすればONに戻して開く
     ・タップ → そのお店のカードに切り替え（view_place の entry=nearby）
     ・店名などは利用者への表示用データだが、念のため textContent で組み立てる */
  const NEARBY_MAX = 5;                   // 表示する最大件数
  const NEARBY_RADIUS_KM = 5;             // 一般の「周辺」とみなす半径
  const NEARBY_SUPPORTER_RADIUS_KM = 20;  // 歓迎店は、少し遠くても先頭に出す半径

  /* カードを開くたびに、本文・画像ギャラリー・「この周辺のお店」のスクロール位置を、縦横とも先頭へ戻す
     （前のカードの横スクロール位置が残らないようにする） */
  function resetCardScroll() {
    const area = document.querySelector("#shopCard .card-scroll-area");
    area.scrollTop = 0;
    area.scrollLeft = 0;
    document.getElementById("shopImageGallery").scrollLeft = 0;
    document.getElementById("nearbyList").scrollLeft = 0;
  }

  function formatDistance(km) {
    if (km < 1) return `${Math.max(1, Math.round(km * 100)) * 10}m`; // 10m単位
    return km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km)}km`;
  }

  function findNearbyShops(shop) {
    const lat = Number(shop.lat);
    const lng = Number(shop.lng);
    const candidates = [];
    allShops.forEach(s => {
      if (!s.published || s.placeid === shop.placeid) return;
      const km = distanceKm(lat, lng, Number(s.lat), Number(s.lng));
      if (!(km >= 0)) return; // 座標が欠けている店舗（NaN）は対象外
      candidates.push({ shop: s, km, supporter: !isEffectiveGeneral(s) });
    });
    candidates.sort((a, b) => a.km - b.km);

    const topSupporter = candidates.find(c => c.supporter && c.km <= NEARBY_SUPPORTER_RADIUS_KM) || null;
    const others = candidates.filter(c => c !== topSupporter && c.km <= NEARBY_RADIUS_KM);
    const list = topSupporter ? [topSupporter, ...others] : others;
    return list.slice(0, NEARBY_MAX);
  }

  function renderNearbyShops(shop) {
    const section = document.getElementById("nearbySection");
    const listEl  = document.getElementById("nearbyList");
    const items   = findNearbyShops(shop);

    listEl.textContent = "";
    listEl.scrollLeft = 0;
    if (items.length === 0) {
      section.style.display = "none"; // 周辺にお店がなければ、見出しごと出さない
      return;
    }

    items.forEach(({ shop: s, km, supporter }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nearby-item" + (supporter ? " is-supporter" : "");
      btn.dataset.placeid = s.placeid;
      const meta = [s.category, formatDistance(km)].filter(Boolean).join("・");
      btn.setAttribute("aria-label", `${supporter ? "サポーター歓迎店 " : ""}${s.name}（${meta}）`);

      const name = document.createElement("div");
      name.className = "nearby-name";
      const dot = document.createElement("span");
      dot.className = "nearby-dot " + (supporter ? "dot-blue" : "dot-red"); // 地図ピンの色に合わせる
      const text = document.createElement("span");
      text.className = "nearby-name-text";
      text.textContent = s.name;
      name.appendChild(dot);
      name.appendChild(text);

      const metaEl = document.createElement("div");
      metaEl.className = "nearby-meta";
      metaEl.textContent = meta;

      btn.appendChild(name);
      btn.appendChild(metaEl);
      listEl.appendChild(btn);
    });
    section.style.display = "block";
  }

  function setupNearbyShops() {
    document.getElementById("nearbyList").addEventListener("click", e => {
      const btn = e.target.closest(".nearby-item");
      if (!btn) return;
      openSavedPlace("shops", btn.dataset.placeid, "nearby"); // 地図の移動・チップの復帰・カード切り替えまで共通処理
    });
  }

  /* ① 「ここに行く」ボタン有効/無効（旧・経路検索タブと同一機能） */
  const goHereBtn = document.getElementById("goHereBtn");
  function setGoHereBtnEnabled(enabled) {
    goHereBtn.disabled = !enabled;
  }

  // 目的地（開いているカード）と出発地が同一の場合は無効化する
  function updateRouteTabState() {
    const isSameAsOrigin =
      originData &&
      currentDestination &&
      originData.placeid === currentDestination.placeid;
    setGoHereBtnEnabled(!!currentDestination && !isSameAsOrigin);
  }

  setGoHereBtnEnabled(false);

  /* 経路検索実行（① カード内「ここに行く」ボタンから呼び出し） */
  function executeRouteSearch() {
    if (!currentDestination) return;

    // 出発地と目的地が同一の場合は経路検索を行わない
    //（ボタン自体は無効化されるが、念のための二重チェック）
    if (originData && originData.placeid === currentDestination.placeid) {
      alert("出発地と目的地が同じため、経路検索できません。\n出発地チェックを外すか、別の場所を出発地に設定してください。");
      return;
    }

    const destName    = encodeURIComponent(currentDestination.name);
    const destPlaceId = encodeURIComponent(currentDestination.placeid);

    // 出発地：originData があればそれを使用、なければ省略
    const origin = originData
      ? `${originData.lat},${originData.lng}`
      : "";

    const url = origin
      ? `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destName}&destination_place_id=${destPlaceId}&travelmode=transit`
      : `https://www.google.com/maps/dir/?api=1&destination=${destName}&destination_place_id=${destPlaceId}&travelmode=transit`;

    trackEvent("route_click", {
      place_type: currentDestination.kind,
      place_id:   currentDestination.placeid,
      place_name: currentDestination.name,
      has_origin: originData ? 1 : 0
    });
    openExternalMapLink(url);
  }

  goHereBtn.addEventListener("click", executeRouteSearch);

  /* ── 検索バークリア ── */
  const searchInput    = document.getElementById("searchInput");
  const searchClearBtn = document.getElementById("searchClearBtn");
  let searchDebounceTimer = null; // 入力デバウンス用
  let isComposing = false;        // IME変換中フラグ

  /* ── カードを「どこから開いたか」（view_place の entry） ──
     map=ピンを直接タップ／search=検索結果のピンをタップ／list=リスト表示から／
     saved=お気に入りから／deeplink=?shop= のURLから */
  let viewEntry = "map";
  function currentEntry() {
    if (viewEntry !== "map") return viewEntry;
    return searchInput.value.trim() ? "search" : "map";
  }
  function openMarkerWithEntry(marker, entry) {
    viewEntry = entry;
    try {
      google.maps.event.trigger(marker, "click");
    } finally {
      viewEntry = "map";
    }
  }

  // カードのスワイプ操作の状態（setupCardGestures で使用）
  let cardDragState = null;  // ドラッグ中の状態。なければ null
  let cardCloseTimer = null; // 閉じるアニメーション中のタイマー

  function updateClearBtn() {
    searchClearBtn.style.display = searchInput.value.length > 0 ? "block" : "none";
  }
  searchClearBtn.addEventListener("click", clearSearch);
  function clearSearch() {
    clearTimeout(searchDebounceTimer);
    lastTrackedKeyword = "";
    searchInput.value = "";
    updateClearBtn();
    refreshShopMarkers();
    refreshStadiumMarkers();
  }

  /* ── fitBounds（検索結果用） ──
     positions: google.maps.LatLng の配列 / padding: 画面端の余白(px) */
  function fitToPositions(positions, padding) {
    if (positions.length === 0) return;
    if (positions.length === 1) {
      map.setCenter(positions[0]);
      map.setZoom(13);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    positions.forEach(p => bounds.extend(p));
    if (padding) {
      map.fitBounds(bounds, padding);
    } else {
      map.fitBounds(bounds);
    }
    google.maps.event.addListenerOnce(map, "bounds_changed", () => {
      if (map.getZoom() > 14) map.setZoom(14);
    });
  }

  /* ── スタジアムマーカー作成 ── */
  function createStadiumMarker(stadium) {
    const marker = new google.maps.Marker({
      position: { lat: Number(stadium.lat), lng: Number(stadium.lng) },
      map,
      title: stadium.name,
      icon: "http://maps.google.com/mapfiles/ms/micons/sportvenue.png"
    });

    marker.addListener("click", () => {
      openCard();
      setTypeBadge("stadium");
      trackEvent("view_place", {
        place_type: "stadium",
        place_id:   stadium.placeid,
        place_name: stadium.name,
        entry:      currentEntry()
      });
      const displayName = (stadium.subname && stadium.subname.trim())
        ? stadium.subname : stadium.name;
      document.getElementById("shopName").innerText = displayName;
      const teamsText = Array.isArray(stadium.teams) && stadium.teams.length
        ? `ホームクラブ: ${stadium.teams.join(" / ")}` : "";
      document.getElementById("shopInfo").innerHTML = teamsText;

      // ⑤ 注意文言はスタジアムカードでは非表示
      document.getElementById("shopNotice").style.display = "none";

      const gallery = document.getElementById("shopImageGallery");
      gallery.innerHTML = "";
      gallery.style.display = "none";

      document.querySelector(".detail-btn").onclick = () => {
        trackEvent("gmaps_open", { place_type: "stadium", place_id: stadium.placeid, place_name: stadium.name });
        openExternalMapLink(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stadium.name)}&query_place_id=${stadium.placeid}`);
      };

      // ② 周辺表示ボタン
      const showAreaBtn = document.getElementById("showAreaBtn");
      showAreaBtn.onclick = () => {
        trackEvent("show_area", { place_id: stadium.placeid, place_name: stadium.name });
        showGeneral = true;
        setChipState(generalChip, true);
        // ② 検索ボックスと検索結果をクリアしてから再描画
        //    （検索キーワードが残っていると店舗のcategory/team検索に
        //      ヒットせず、周辺の一般店舗や他スタジアムが表示されない不具合対策）
        clearSearch();
        // ② ピン自体は絞り込まず、stadium.radius を「表示範囲」の
        //   基準として使い、その範囲がちょうど収まるようfitBoundsする
        map.fitBounds(boundsFromRadius(
          Number(stadium.lat), Number(stadium.lng),
          Number(stadium.radius) || 3
        ));
        closeCard();
      };

      const r = Number(stadium.radius) || 3;
      const zoom = r <= 1 ? 15 : r <= 2 ? 14 : r <= 3 ? 13 : r <= 5 ? 12 : 11;
      map.setCenter({ lat: Number(stadium.lat), lng: Number(stadium.lng) });
      map.setZoom(zoom);

      currentDestination = {
        type: "stadiums",
        kind: "stadium", // 計測用の種別（view_place の place_type と同じ値）
        placeid: stadium.placeid,
        name: displayName,
        lat: Number(stadium.lat),
        lng: Number(stadium.lng)
      };
      // 既にこの場所が出発地として設定されている場合はチェック状態を反映
      setOriginChk.checked = !!(originData && originData.placeid === stadium.placeid);
      updateRouteTabState();
      updateSaveBtnDisplay();
      // ② スタジアムカードでは「周辺のお店を見る」（主ボタン）を表示し、圏内の件数を案内する
      document.getElementById("showAreaWrap").style.display = "block";
      updateShowAreaBlock(stadium);
      // リンクのコピーは店舗カードのみ（スタジアムは直リンク対象外）
      document.getElementById("copyLinkBtn").style.display = "none";
      syncUrlToShop(null);
      resetCardScroll();
      document.getElementById("nearbySection").style.display = "none"; // スタジアムには「周辺のお店を見る」がある
    });

    marker.stadiumData = stadium;
    stadiumMarkers.push(marker);
    return marker;
  }

  /* ── スタジアム周辺（stadium.radius km 以内）の掲載店舗数 ──
     ・公開中の店舗が対象。verified=false の歓迎店は、一般店舗と同じ扱い（歓迎店の件数には含めない）
     ・座標が欠けている店舗（距離がNaN）は数えない */
  function countShopsNearStadium(stadium) {
    const r   = Number(stadium.radius) || 3;
    const lat = Number(stadium.lat);
    const lng = Number(stadium.lng);
    let total = 0;
    let supporters = 0;
    allShops.forEach(s => {
      if (!s.published) return;
      const d = distanceKm(lat, lng, Number(s.lat), Number(s.lng));
      if (!(d <= r)) return;
      total++;
      if (!isEffectiveGeneral(s)) supporters++;
    });
    return { r, total, supporters };
  }

  /* ── 「周辺のお店を見る」ボタンと件数の案内（スタジアムカード） ──
     圏内に掲載店がない場合は、ボタンを押せない状態にして、その旨を表示する */
  function updateShowAreaBlock(stadium) {
    const btn     = document.getElementById("showAreaBtn");
    const caption = document.getElementById("showAreaCaption");
    const { r, total, supporters } = countShopsNearStadium(stadium);
    if (total > 0) {
      btn.disabled = false;
      caption.textContent = `半径${r}km圏内に ${total}件` +
        (supporters > 0 ? `（サポーター歓迎店 ${supporters}件）` : "");
    } else {
      btn.disabled = true;
      caption.textContent = `半径${r}km圏内には、掲載しているお店がまだありません。`;
    }
  }

  /* ── verified 判定 ──
     supportLevel!==0（サポーター歓迎店）のうち、店舗からの掲載許可の
     回答が得られていない（verified===false）場合は、supportLevel=0
     の一般店舗と同一の扱いとする。verified未設定（過去データ）や
     trueの場合は従来通りサポーター歓迎店として扱う。 */
  function isEffectiveGeneral(shop) {
    if (shop.supportLevel === 0) return true;
    return shop.verified === false;
  }

  /* ── 店舗画像取得 ──
     shops.image（単数フィールド）にカンマ区切りで複数URLを設定する
     方式に対応（例: "https://a.jpg,https://b.jpg"）。
     従来のshops.images（配列）が設定されている場合はそちらを優先する
     （後方互換）。 */
  function getShopImages(shop) {
    if (Array.isArray(shop.images) && shop.images.length) return shop.images;
    if (shop.image) {
      return shop.image
        .split(",")
        .map(url => url.trim())
        .filter(url => url.length > 0);
    }
    return [];
  }

  /* ── 店舗マーカー作成 ── */
  function createShopMarker(shop) {
    const isSupporter = !isEffectiveGeneral(shop);
    const marker = new google.maps.Marker({
      position: { lat: Number(shop.lat), lng: Number(shop.lng) },
      map,
      title: shop.name,
      icon: isSupporter
        ? "http://maps.google.com/mapfiles/ms/micons/blue-dot.png"
        : "http://labs.google.com/ridefinder/images/mm_20_red.png"
    });

    marker.addListener("click", () => {
      openCard();
      setTypeBadge(isSupporter ? "supporter" : "general");
      trackEvent("view_place", {
        place_type: isSupporter ? "supporter" : "general",
        place_id:   shop.placeid,
        place_name: shop.name,
        entry:      currentEntry()
      });
      document.getElementById("shopName").innerText = shop.name;
      const teamLine = (isSupporter && shop.team)
        ? `<span class="team-line">推しクラブ: ${shop.team}</span><br>` : "";

      // ③ サッカー熱狂度（supportLevel 0〜5）を炎アイコンで表現
      const level = Math.min(Math.max(Number(shop.supportLevel) || 0, 0), 5);
      const flameLine = (isSupporter && level > 0)
        ? `サッカー熱狂度: ${iconSvg("flame").repeat(level)}<br>` : "";

      // ③ 訪問済み・試合放映バッジ
      // ① supportLevel=0（非サポーター店舗）では「訪問済み」表示は不要
      const badges = [];
      if (isSupporter && shop.visited) badges.push(`${iconSvg("check")} 訪問済み`);
      if (shop.screen) badges.push(`${iconSvg("tv")} 試合放映あり`);
      const badgeLine = badges.length ? `${badges.join("　")}<br>` : "";

      // 写真・ひとことの表示対象：サポーター歓迎店、およびsupportLevel=0の一般店舗。
      // （掲載許可が未回答で一般店舗扱いとなった歓迎店[verified=false]は、従来どおり表示しない）
      const showRichInfo = isSupporter || shop.supportLevel === 0;
      const noteLine = (showRichInfo && shop.note) ? `${shop.note}` : "";
      document.getElementById("shopInfo").innerHTML =
        teamLine + flameLine + `ジャンル: ${shop.category || ""}<br>` + badgeLine + noteLine;

      // ⑤ 注意文言は店舗カードのみ表示
      document.getElementById("shopNotice").style.display = "block";

      const gallery = document.getElementById("shopImageGallery");
      const images = showRichInfo ? getShopImages(shop) : [];
      if (images.length) {
        gallery.innerHTML = images
          .map(url => `<img src="${url}" class="shop-image-item" alt="${escapeAttr(shop.name)}の写真">`)
          .join("");
        gallery.style.display = "flex";
      } else {
        gallery.innerHTML = "";
        gallery.style.display = "none";
      }
      document.querySelector(".detail-btn").onclick = () => {
        trackEvent("gmaps_open", { place_type: isSupporter ? "supporter" : "general", place_id: shop.placeid, place_name: shop.name });
        openExternalMapLink(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.name)}&query_place_id=${shop.placeid}`);
      };

      currentDestination = {
        type: "shops",
        kind: isSupporter ? "supporter" : "general", // 計測用の種別（view_place の place_type と同じ値）
        placeid: shop.placeid,
        name: shop.name,
        lat: Number(shop.lat),
        lng: Number(shop.lng)
      };
      // 既にこの場所が出発地として設定されている場合はチェック状態を反映
      setOriginChk.checked = !!(originData && originData.placeid === shop.placeid);
      updateRouteTabState();
      updateSaveBtnDisplay();
      // ② 店舗カードでは「周辺のお店を見る」を非表示
      document.getElementById("showAreaWrap").style.display = "none";
      // 店舗カードではリンクのコピーを表示し、URLを ?shop=<placeid> に更新
      document.getElementById("copyLinkBtn").style.display = "flex";
      syncUrlToShop(shop.placeid);
      // 別の場所に切り替えたとき（「この周辺のお店」から移ったときなど）に、先頭から表示する
      resetCardScroll();
      renderNearbyShops(shop);
    });

    marker.shopData = shop;
    shopMarkers.push(marker);
    return marker;
  }

  /* ── 店舗マーカー再描画 ── */
  function refreshShopMarkers() {
    updateSupporterCount();
    shopMarkers.forEach(m => m.setMap(null));
    shopMarkers = [];

    const keyword  = searchInput.value.trim();
    const variants = keyword ? normalizeKeyword(keyword) : [];

    // ① 検索ボックスは shops.name / shops.category / shops.team / shops.prefecture を検索対象とする
    //   （ピンの絞り込みは検索キーワード・チップのみで行う）
    allShops.filter(shop => {
      if (!shop.published) return false;
      // verified=falseのサポーター歓迎店は一般店舗と同一の表示条件とする
      if (isEffectiveGeneral(shop) && !showGeneral) return false;
      if (variants.length) {
        return (
          matchField(shop.name,     variants) ||
          matchField(shop.category, variants) ||
          matchField(shop.team,     variants) ||
          matchPrefecture(shop.prefecture, variants)
        );
      }
      return true;
    }).forEach(shop => createShopMarker(shop));

    updateSearchStatus();
  }

  /* ── スタジアムマーカー再描画 ──
     ※検索ヒット時のズームは fitToSearchResults に集約（店舗ヒットとの同時ヒットを考慮するため） */
  function refreshStadiumMarkers() {
    stadiumMarkers.forEach(m => m.setMap(null));
    stadiumMarkers = [];

    if (!showStadiums) { updateSearchStatus(); return; }

    const keyword  = searchInput.value.trim();
    const variants = keyword ? normalizeKeyword(keyword) : [];

    allStadiums.filter(s => {
      if (variants.length) {
        const teamsStr = Array.isArray(s.teams) ? s.teams.join(" ") : (s.teams || "");
        return (
          matchField(s.name,       variants) ||
          matchField(s.subname,    variants) ||
          matchPrefecture(s.prefecture, variants) ||
          matchField(s.city,       variants) ||
          matchField(teamsStr,     variants)
        );
      }
      return true;
    }).forEach(s => createStadiumMarker(s));

    updateSearchStatus();
  }

  function refreshAllMarkers() {
    refreshShopMarkers();
    refreshStadiumMarkers();
  }

  /* ── 検索結果の件数表示（チップ行の下） ──
     ・検索中：「○○」の検索結果：店舗 N件・スタジアム M件
     ・0件　：見つからなかったことと、探し方のヒントを表示
     ・一般店舗／スタジアムが非表示のときは、検索対象外になっている旨も添える
     ・データ読み込み前は表示しない（読み込み前に「見つかりません」と出さない）
     ※検索語は利用者の入力なので textContent で表示する（HTMLとして解釈させない） */
  function updateSearchStatus() {
    const el = document.getElementById("searchStatus");
    if (!el) return;
    const keyword   = searchInput.value.trim();
    const dataReady = allShops.length > 0 && allStadiums.length > 0;

    if (!keyword || !dataReady) {
      el.style.display = "none";
      el.textContent = "";
      document.body.classList.remove("is-searching");
      return;
    }

    const shopsN    = shopMarkers.length;
    const stadiumsN = stadiumMarkers.length;
    const label     = keyword.length > 14 ? keyword.slice(0, 14) + "…" : keyword;

    const main  = document.createElement("div");
    const notes = [];
    if (shopsN + stadiumsN === 0) {
      main.textContent = `「${label}」は見つかりませんでした`;
      notes.push("店名・地名・クラブ名・ジャンルで探せます。");
      el.classList.add("is-empty");
    } else {
      const parts = [];
      if (shopsN > 0)    parts.push(`店舗 ${shopsN}件`);
      if (stadiumsN > 0) parts.push(`スタジアム ${stadiumsN}件`);
      main.textContent = `「${label}」の検索結果：${parts.join("・")}`;
      el.classList.remove("is-empty");
    }

    const hidden = [];
    if (!showGeneral)  hidden.push("一般店舗");
    if (!showStadiums) hidden.push("スタジアム");
    if (hidden.length) notes.push(`${hidden.join("・")}は非表示のため、検索対象外です。`);

    el.textContent = "";
    el.appendChild(main);
    notes.forEach(text => {
      const d = document.createElement("div");
      d.className = "ss-note";
      d.textContent = text;
      el.appendChild(d);
    });
    el.style.display = "block";
    document.body.classList.add("is-searching"); // 検索中は初回バナーを隠す（件数表示と重なるため）
  }

  /* ── ② 検索後ズーム ──
     スタジアム・店舗のヒット状況に応じて表示範囲を決める。
     ・スタジアムのみ：ヒットしたスタジアム全体
     ・店舗のみ    ：出発地/現在地がある場合は「基準点＋最寄りの1店舗」、なければヒット全店舗
     ・両方ヒット  ：スタジアム全件＋店舗（基準点がある場合は最寄り1店舗）を含む範囲
     ・地名ヒット  ：上記より優先し、該当エリア（都道府県・市区町村）の全ピンが収まる範囲
     これにより店名検索時にスタジアム側へ引っ張られず、全国チェーン店でも広域に飛びにくい。 */
  function fitToSearchResults() {
    const keyword = searchInput.value.trim();
    if (!keyword) return;

    // 出発地に設定したスタジアム自身だけがヒットした場合は、そのスタジアムへの無駄な移動を避ける
    const isOnlyOriginStadiumItself =
      originData &&
      originData.type === "stadiums" &&
      stadiumMarkers.length === 1 &&
      stadiumMarkers[0].stadiumData.placeid === originData.placeid;

    // 地名（都道府県／スタジアムの市区町村）で検索した場合は、該当エリアの全ピンが収まる範囲に移動する。
    // 「基準点＋最寄り1件」のロジックのままだと、遠方の地名を検索しても最寄りの1件だけが対象となり、
    // 遠征先のエリア全体が見えないため。
    const areaVariants = normalizeKeyword(keyword);
    const areaPositions = [
      ...stadiumMarkers
        .filter(m => matchPrefecture(m.stadiumData.prefecture, areaVariants) || matchField(m.stadiumData.city, areaVariants))
        .map(m => m.getPosition()),
      ...shopMarkers
        .filter(m => matchPrefecture(m.shopData.prefecture, areaVariants))
        .map(m => m.getPosition())
    ];
    const onlyOriginHit = isOnlyOriginStadiumItself && shopMarkers.length === 0;
    if (areaPositions.length > 0 && !onlyOriginHit) {
      fitToPositions(areaPositions, 80);
      return;
    }

    const stadiumPositions = isOnlyOriginStadiumItself
      ? []
      : stadiumMarkers.map(m => m.getPosition());
    let shopPositions = shopMarkers.map(m => m.getPosition());

    if (stadiumPositions.length === 0 && shopPositions.length === 0) return;

    const base = originData
      ? new google.maps.LatLng(originData.lat, originData.lng)
      : userLocation
        ? new google.maps.LatLng(userLocation.lat, userLocation.lng)
        : null;

    // 基準点がある場合、店舗は最寄りの1件に絞る
    if (base && shopPositions.length > 0) {
      let nearest = null;
      let minDist = Infinity;
      shopPositions.forEach(p => {
        const d = google.maps.geometry
          ? google.maps.geometry.spherical.computeDistanceBetween(base, p)
          : Math.hypot(p.lat() - base.lat(), p.lng() - base.lng());
        if (d < minDist) { minDist = d; nearest = p; }
      });
      shopPositions = [nearest];
    }

    const points = [...stadiumPositions, ...shopPositions];

    if (shopPositions.length === 0) {
      // スタジアムのみ（従来どおり余白なし）
      fitToPositions(points);
      return;
    }

    // 店舗のみで基準点がある場合は、基準点も範囲に含める（従来仕様）
    if (stadiumPositions.length === 0 && base) points.push(base);
    fitToPositions(points, 80);
  }

  /* ── フィルターチップ（検索バーの下） ──
     ・サポーター歓迎店：常に表示（切り替え不可）。件数を表示し、タップすると「常に表示」とお知らせする
     ・一般店舗／スタジアム：タップでON/OFF。状態は塗り・色で示し、aria-pressed にも反映する
     ・ドットの色は地図ピンの色（歓迎店=青／一般店舗=赤）に合わせ、凡例を兼ねる */
  const chipSupporter = document.getElementById("chipSupporter");
  const generalChip   = document.getElementById("chipGeneral");
  const stadiumChip   = document.getElementById("chipStadium");

  function setChipState(chip, on) {
    chip.classList.toggle("on", on);
    chip.classList.toggle("off", !on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
  }

  // サポーター歓迎店の件数（公開中で、掲載許可済みの歓迎店）
  function updateSupporterCount() {
    const el = document.getElementById("supporterCount");
    if (!el) return;
    const n = allShops.filter(s => s.published && !isEffectiveGeneral(s)).length;
    el.textContent = n > 0 ? String(n) : "";
  }

  chipSupporter.addEventListener("click", () => {
    trackEvent("tab_click", { tab: "supporter" });
    showToast("サポーター歓迎店は、常に地図に表示されます。");
  });

  stadiumChip.addEventListener("click", () => {
    showStadiums = !showStadiums;
    trackEvent("tab_click", { tab: "stadium", on: showStadiums ? 1 : 0 });
    setChipState(stadiumChip, showStadiums);
    clearSearch();
    refreshStadiumMarkers();
  });
  setChipState(stadiumChip, true);

  generalChip.addEventListener("click", () => {
    showGeneral = !showGeneral;
    trackEvent("tab_click", { tab: "general", on: showGeneral ? 1 : 0 });
    setChipState(generalChip, showGeneral);
    clearSearch();
    refreshShopMarkers();
  });
  setChipState(generalChip, true);

  /* ── タブ：保存 ── */
  const savedTab    = document.getElementById("savedTab");
  const savedScreen = document.getElementById("savedScreen");
  const savedList   = document.getElementById("savedList");
  const closeSavedBtn = document.getElementById("closeSavedBtn");

  /* ── 保存リストの項目から、地図上のピンを開く ──
     ・ピンの特定は店名ではなく placeid で行う（同名チェーン店の取り違え防止）
     ・検索キーワードやタブOFFで非表示になっている場合は、表示を戻してから開く */
  function findMarkerByPlaceId(type, placeid) {
    return type === "shops"
      ? shopMarkers.find(m => m.shopData && m.shopData.placeid === placeid)
      : stadiumMarkers.find(m => m.stadiumData && m.stadiumData.placeid === placeid);
  }

  function openSavedPlace(type, placeid, entry) {
    const data = type === "shops"
      ? allShops.find(s => s.placeid === placeid)
      : allStadiums.find(s => s.placeid === placeid);
    if (!data) return;

    if (type === "shops") {
      map.setCenter({ lat: Number(data.lat), lng: Number(data.lng) });
      map.setZoom(15);
    }

    let marker = findMarkerByPlaceId(type, placeid);

    // 検索キーワードで絞り込まれている場合は解除
    if (!marker && searchInput.value.trim()) {
      clearSearch();
      marker = findMarkerByPlaceId(type, placeid);
    }
    // タブのOFFで隠れている場合はONに戻す
    if (!marker) {
      if (type === "shops" && !showGeneral && isEffectiveGeneral(data)) {
        showGeneral = true;
        setChipState(generalChip, true);
        refreshShopMarkers();
      } else if (type === "stadiums" && !showStadiums) {
        showStadiums = true;
        setChipState(stadiumChip, true);
        refreshStadiumMarkers();
      }
      marker = findMarkerByPlaceId(type, placeid);
    }

    if (marker) {
      openMarkerWithEntry(marker, entry || "saved");
    } else {
      showToast("この場所は現在表示できません。");
    }
  }

  /* ── 店舗への直リンク（?shop=<placeid>）──
     データ読み込み完了後に一度だけ、該当店舗のカードを開く。
     見つからない（存在しない・非公開）場合は、お知らせを出してURLを元に戻す。
     地図の移動・検索やタブで隠れていた場合の復帰は、保存リストと共通の openSavedPlace が担う。 */
  function openPendingDeepLink() {
    if (!pendingDeepLinkShopId) return;
    const id = pendingDeepLinkShopId;
    pendingDeepLinkShopId = null;

    if (!allShops.some(s => s.placeid === id)) {
      trackEvent("deeplink_open", { place_id: id, found: 0 });
      showToast("この店舗は見つかりませんでした。");
      syncUrlToShop(null);
      return;
    }

    openSavedPlace("shops", id, "deeplink");
    const opened = !!currentDestination && currentDestination.placeid === id;
    trackEvent("deeplink_open", { place_id: id, found: opened ? 1 : 0 });
    if (!opened) syncUrlToShop(null); // 非公開などで開けなかった場合
  }

  /* ── 店舗リンクのコピー ──
     ・クリップボードAPI → 使えない環境では旧方式 → それも不可なら、手動コピー用に表示 */
  const copyLinkBtn = document.getElementById("copyLinkBtn");
  const copyLinkLabel = copyLinkBtn.querySelector("span");
  const COPY_LABEL_DEFAULT = copyLinkLabel.textContent;
  let copyLabelTimer = null;

  async function copyTextToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* 旧方式にフォールバック */ }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  copyLinkBtn.addEventListener("click", async () => {
    if (!currentDestination || currentDestination.type !== "shops") return;
    const url = buildShopUrl(currentDestination.placeid);
    trackEvent("copy_link", {
      place_type: currentDestination.kind,
      place_id:   currentDestination.placeid,
      place_name: currentDestination.name
    });
    const ok = await copyTextToClipboard(url);
    if (ok) {
      copyLinkLabel.textContent = "コピーしました";
      clearTimeout(copyLabelTimer);
      copyLabelTimer = setTimeout(() => { copyLinkLabel.textContent = COPY_LABEL_DEFAULT; }, 2000);
    } else {
      window.prompt("リンクをコピーしてください", url);
    }
  });

  function renderSavedList() {
    const data = loadSavedData();
    savedList.innerHTML = "";

    const shopItems = data.shops.map(placeid => {
      const shop = allShops.find(s => s.placeid === placeid);
      return shop ? { type: "shops", placeid, name: shop.name, sub: [shop.prefecture, shop.category].filter(Boolean).join(" ・ ") } : null;
    }).filter(Boolean);

    const stadiumItems = data.stadiums.map(placeid => {
      const st = allStadiums.find(s => s.placeid === placeid);
      if (!st) return null;
      const displayName = (st.subname && st.subname.trim()) ? st.subname : st.name;
      const teamsStr = Array.isArray(st.teams) ? st.teams.join(" / ") : "";
      return { type: "stadiums", placeid, name: displayName, sub: [st.prefecture, teamsStr].filter(Boolean).join(" ・ ") };
    }).filter(Boolean);

    const items = [...stadiumItems, ...shopItems];

    if (items.length === 0) {
      savedList.innerHTML = '<div class="saved-empty">保存した店舗・スタジアムはありません</div>';
      return;
    }

    items.forEach(item => {
      const row = document.createElement("div");
      row.className = "saved-item";

      const icon = item.type === "stadiums" ? iconSvg("ball") : iconSvg("restaurant");

      row.innerHTML = `
        <div class="saved-item-main">
          <span class="saved-item-icon">${icon}</span>
          <div class="saved-item-text">
            <span class="saved-item-name">${item.name}</span>
            <span class="saved-item-sub">${item.sub}</span>
          </div>
        </div>
        <button class="saved-item-remove">削除</button>
      `;

      // 項目タップ → 地図に戻ってその場所を表示
      row.querySelector(".saved-item-main").addEventListener("click", () => {
        savedScreen.style.display = "none";
        openSavedPlace(item.type, item.placeid);
      });

      // 削除ボタン
      row.querySelector(".saved-item-remove").addEventListener("click", () => {
        toggleSaved(item.type, item.placeid);
        renderSavedList();
        if (currentDestination && currentDestination.placeid === item.placeid) {
          updateSaveBtnDisplay();
        }
      });

      savedList.appendChild(row);
    });
  }

  savedTab.addEventListener("click", () => {
    trackEvent("tab_click", { tab: "saved" });
    renderSavedList();
    savedScreen.style.display = "flex";
  });

  closeSavedBtn.addEventListener("click", () => {
    savedScreen.style.display = "none";
  });

  /* ── タブ：リスト表示（③ 旧・経路検索タブの代替機能） ──
     現在地図上に表示されている（検索・絞り込み後の）店舗・スタジアムを
     一覧表示する。項目タップでそのピンのクリックと同じ動作を発火させる。 */
  const listTab    = document.getElementById("listTab");
  const listScreen = document.getElementById("listScreen");
  const listViewList = document.getElementById("listViewList");
  const closeListBtn = document.getElementById("closeListBtn");

  function renderListView() {
    listViewList.innerHTML = "";

    // 現在の地図表示範囲内にあるマーカーのみを対象とする
    const bounds = map.getBounds();
    const isVisible = m => !bounds || bounds.contains(m.getPosition());

    const stadiumItems = stadiumMarkers.filter(isVisible).map(m => {
      const st = m.stadiumData;
      const displayName = (st.subname && st.subname.trim()) ? st.subname : st.name;
      const teamsStr = Array.isArray(st.teams) ? st.teams.join(" / ") : "";
      return {
        type: "stadiums",
        marker: m,
        name: displayName,
        sub: [st.prefecture, teamsStr].filter(Boolean).join(" ・ ")
      };
    });

    const shopItems = shopMarkers.filter(isVisible).map(m => {
      const shop = m.shopData;
      return {
        type: "shops",
        marker: m,
        name: shop.name,
        sub: [shop.prefecture, shop.category].filter(Boolean).join(" ・ ")
      };
    });

    const items = [...stadiumItems, ...shopItems];

    if (items.length === 0) {
      listViewList.innerHTML = '<div class="saved-empty">現在の表示範囲内に店舗・スタジアムはありません</div>';
      return;
    }

    items.forEach(item => {
      const row = document.createElement("div");
      row.className = "saved-item";

      const icon = item.type === "stadiums" ? iconSvg("ball") : iconSvg("restaurant");

      row.innerHTML = `
        <div class="saved-item-main">
          <span class="saved-item-icon">${icon}</span>
          <div class="saved-item-text">
            <span class="saved-item-name">${item.name}</span>
            <span class="saved-item-sub">${item.sub}</span>
          </div>
        </div>
      `;

      // 項目タップ → リストを閉じて地図上のピンと同じ動作（カード表示）
      row.querySelector(".saved-item-main").addEventListener("click", () => {
        listScreen.style.display = "none";
        map.setCenter(item.marker.getPosition());
        map.setZoom(15);
        openMarkerWithEntry(item.marker, "list");
      });

      listViewList.appendChild(row);
    });
  }

  listTab.addEventListener("click", () => {
    trackEvent("tab_click", { tab: "list" });
    renderListView();
    listScreen.style.display = "flex";
  });

  closeListBtn.addEventListener("click", () => {
    listScreen.style.display = "none";
  });

  /* ── ヘルプ（使い方）画面 ── */
  const helpBtn      = document.getElementById("helpBtn");
  const helpScreen   = document.getElementById("helpScreen");
  const closeHelpBtn = document.getElementById("closeHelpBtn");

  helpBtn.addEventListener("click", () => {
    trackEvent("help_open", {});
    helpScreen.style.display = "flex";
  });

  closeHelpBtn.addEventListener("click", () => {
    helpScreen.style.display = "none";
  });

  /* ── 検索バー入力 ──
     ・IME変換中（未確定文字）は検索しない
     ・入力が止まって300ms後に再描画（1文字ごとの地図移動を防ぐ）
     ・キーワードが空になった場合は即時反映 */
  let lastTrackedKeyword = "";
  function runSearch() {
    searchDebounceTimer = null;
    refreshAllMarkers();
    fitToSearchResults(); // ② 検索後ズーム

    // 計測：検索語とヒット件数（0件の頻度や、よく探されている語の把握用）
    const kw = searchInput.value.trim();
    if (!kw) {
      lastTrackedKeyword = "";
    } else if (kw !== lastTrackedKeyword) {
      lastTrackedKeyword = kw;
      trackEvent("search", {
        search_term:   kw,
        shop_hits:     shopMarkers.length,
        stadium_hits:  stadiumMarkers.length
      });
    }
  }
  function scheduleSearch() {
    clearTimeout(searchDebounceTimer);
    if (!searchInput.value.trim()) {
      runSearch();
      return;
    }
    searchDebounceTimer = setTimeout(runSearch, 300);
  }

  searchInput.addEventListener("keydown", e => {
    // IME変換中のEnter（変換の確定）は無視する
    if (e.key !== "Enter" || e.isComposing || isComposing) return;
    e.preventDefault();
    clearTimeout(searchDebounceTimer);
    runSearch();
    searchInput.blur(); // キーボードを閉じて、検索結果の地図が見えるようにする
  });

  searchInput.addEventListener("compositionstart", () => {
    isComposing = true;
  });
  searchInput.addEventListener("compositionend", () => {
    isComposing = false;
    scheduleSearch();
  });
  searchInput.addEventListener("input", () => {
    // ② カードを開いた状態から検索を始めた場合はカードを閉じる
    const card = document.getElementById("shopCard");
    if (card.style.display !== "none") closeCard();
    updateClearBtn();
    if (isComposing) return;
    scheduleSearch();
  });

  /* ── データ読込（リトライ＋タイムアウト付き） ──
     長時間タブを放置した後、Firestoreの接続が内部的に切れたままになる
     問題への対策。onSnapshotによるリアルタイム監視と、復帰時の強制
     再接続を組み合わせて確実性を高める。 */

  /* onSnapshot でリアルタイム監視 ── 接続が生きている限り常に最新を反映 */
  let unsubShops    = null;
  let unsubStadiums = null;

  // 再接続処理から「実際に新しいデータが来たか」を判定するためのタイムスタンプ
  let lastShopsSnapshotAt    = 0;
  let lastStadiumsSnapshotAt = 0;

  /* ⑤ 店舗・スタジアム両方の初回読み込みが完了したらローディング画面を隠す */
  function hideLoadingOverlayIfReady() {
    if (lastShopsSnapshotAt > 0 && lastStadiumsSnapshotAt > 0) {
      hideLoadingOverlay();
      hideToast("load_error"); // 遅れてデータが届いた場合は、読み込み失敗の案内だけを消す
      openPendingDeepLink();
    }
  }

  function subscribeShops() {
    if (unsubShops) { unsubShops(); unsubShops = null; }
    unsubShops = db.collection("shops").onSnapshot(
      snapshot => {
        lastShopsSnapshotAt = Date.now();
        const newData = [];
        snapshot.forEach(doc => newData.push(doc.data()));
        allShops = newData;
        refreshShopMarkers();
        hideLoadingOverlayIfReady();
      },
      err => {
        console.warn("shops onSnapshot エラー:", err);
        unsubShops = null;
        // エラー時はフォールバックとして1回getを試みる
        db.collection("shops").get({ source: "server" })
          .then(snapshot => {
            lastShopsSnapshotAt = Date.now();
            const newData = [];
            snapshot.forEach(doc => newData.push(doc.data()));
            allShops = newData;
            refreshShopMarkers();
            hideLoadingOverlayIfReady();
          }).catch(() => {});
      }
    );
  }

  function subscribeStadiums() {
    if (unsubStadiums) { unsubStadiums(); unsubStadiums = null; }
    unsubStadiums = db.collection("stadiums").onSnapshot(
      snapshot => {
        lastStadiumsSnapshotAt = Date.now();
        const newData = [];
        snapshot.forEach(doc => newData.push(doc.data()));
        allStadiums = newData;
        refreshStadiumMarkers();
        hideLoadingOverlayIfReady();
      },
      err => {
        console.warn("stadiums onSnapshot エラー:", err);
        unsubStadiums = null;
        db.collection("stadiums").get({ source: "server" })
          .then(snapshot => {
            lastStadiumsSnapshotAt = Date.now();
            const newData = [];
            snapshot.forEach(doc => newData.push(doc.data()));
            allStadiums = newData;
            refreshStadiumMarkers();
            hideLoadingOverlayIfReady();
          }).catch(() => {});
      }
    );
  }

  /* 互換用エイリアス（他箇所から呼ばれているloadXxx()をそのまま使えるように） */
  function loadShops()    { subscribeShops();    }
  function loadStadiums() { subscribeStadiums(); }

  /* ── タブ復帰時に再接続（visibilitychange + pageshow 併用） ──
     放置後はFirestoreのWebSocket接続が切断されonSnapshotが止まるため、
     復帰時にネットワークを再確立してリスナーを張り直す。 */
  let isReloading  = false;
  let lastReloadAt = 0;
  function reloadOnResume() {
    const now = Date.now();
    // 前回の再接続処理がまだ完了していない間は多重実行しない
    // （disableNetwork/enableNetworkの二重呼び出しでFirestoreの接続状態が
    //   固まったままになり、ピンが復活しなくなる不具合の対策）
    if (isReloading || now - lastReloadAt < 3000) return;
    isReloading = true;
    lastReloadAt = now;
    const reloadStartedAt = now;

    // リスナーをいったん解除してからネットワーク再接続→再登録
    if (unsubShops)    { unsubShops();    unsubShops    = null; }
    if (unsubStadiums) { unsubStadiums(); unsubStadiums = null; }

    db.disableNetwork()
      .then(() => db.enableNetwork())
      .catch(() => db.enableNetwork().catch(() => {}))
      .finally(() => {
        subscribeShops();
        subscribeStadiums();

        // 一定時間経ってもonSnapshotから新しいデータが来なければ
        // 強制的にサーバーから再取得する保険（詰まり対策）
        setTimeout(() => {
          if (lastShopsSnapshotAt < reloadStartedAt) {
            db.collection("shops").get({ source: "server" })
              .then(snapshot => {
                lastShopsSnapshotAt = Date.now();
                const newData = [];
                snapshot.forEach(doc => newData.push(doc.data()));
                allShops = newData;
                refreshShopMarkers();
              }).catch(() => {});
          }
          if (lastStadiumsSnapshotAt < reloadStartedAt) {
            db.collection("stadiums").get({ source: "server" })
              .then(snapshot => {
                lastStadiumsSnapshotAt = Date.now();
                const newData = [];
                snapshot.forEach(doc => newData.push(doc.data()));
                allStadiums = newData;
                refreshStadiumMarkers();
              }).catch(() => {});
          }
          isReloading = false;
        }, 4000);
      });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reloadOnResume();
  });

  window.addEventListener("pageshow", () => {
    reloadOnResume();
  });

  /* ── ② 手動リロードボタン ──
     ホーム画面起動時など、自動リトライでもピンが復活しない場合の
     ユーザー自身によるリカバリー手段。押すたびに強制的に
     再接続処理を実行する。 */
  const reloadPinsBtn = document.getElementById("reloadPinsBtn");
  if (reloadPinsBtn) {
    reloadPinsBtn.addEventListener("click", () => {
      reloadPinsBtn.classList.remove("spinning");
      // 強制再生成でアニメーションを毎回再生させる
      void reloadPinsBtn.offsetWidth;
      reloadPinsBtn.classList.add("spinning");
      // ボタン手動操作時は連打防止用のクールダウンを無視して即実行したいので、
      // lastReloadAt を直接リセットしてから呼び出す
      lastReloadAt = 0;
      reloadOnResume();
    });
  }

  /* ── カード閉じる ── */
  setupCardGestures();
  setupNearbyShops();

  /* ── 初回ロード ── */
  loadShops();
  loadStadiums();

  /* ── ① 起動時ウォッチドッグ ──
     ホーム画面アイコンからの新規起動（コールドスタート）時は
     visibilitychange/pageshowが発火しないため、上記の復帰時
     再接続ロジックが働かない。起動直後にFirestoreの初回接続が
     失敗して一切ピンが表示されないケースの対策として、起動から
     一定時間経ってもデータが1件も来ていなければ自動的に
     reloadOnResume() を実行し、再接続を試みる。 */
  const appLaunchedAt = Date.now();
  setTimeout(() => {
    if (lastShopsSnapshotAt < appLaunchedAt && lastStadiumsSnapshotAt < appLaunchedAt) {
      reloadOnResume();
    }
  }, 6000);

  /* ⑤ 万一データ取得が長時間失敗し続けた場合の保険として、
     一定時間経過後はローディング画面を強制的に閉じる
     （地図・再読み込みボタンに手動でアクセスできるようにするため） */
  setTimeout(() => {
    hideLoadingOverlay();
    // データが届いていない場合は、空の地図のままにせず案内を出す
    if (lastShopsSnapshotAt === 0 || lastStadiumsSnapshotAt === 0) {
      showToast("店舗データを読み込めませんでした。右下の再読み込みボタンをお試しください。", 8000, "load_error");
      trackEvent("load_error", { reason: "data_timeout" });
    }
  }, 12000);

  /* ── ブラウザのオートフィル対応：ページ読込時にクリアボタン表示を更新 ── */
  updateClearBtn();
};
