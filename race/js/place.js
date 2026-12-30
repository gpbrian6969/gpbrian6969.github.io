// The website's version of js/place.js: rooms by number, a link to invite friends, full screen.
import { CIRCUITS } from './circuits.js';
import { toBytes, fromBytes } from './save.js';
export const WEB = true;
export const meet = () => import('./rtc.js').then(m => m.lobby()).catch(e => { console.error(e); return null; }); // only fetched when someone goes online
export const person = async () => null;
// Saves under a code (see keep.js), fetched when somebody uses them
export const cloud = async () => { const K = await import('./keep.js'); return { ...K, async load(c) { const r = await K.load(c); for (const g of r.got) { g.gone = g.bytes === null; g.save = g.bytes ? await fromBytes(g.bytes).catch(() => null) : null; } r.got = r.got.filter(g => g.gone || g.save); return r; }, save: async (c, s, urls) => K.save(c, s && await toBytes(s), urls) }; };
// the page was opened by a link to a save
const inLink = () => (/save=/i.test(location.hash) ? location.hash : null), first = inLink(); export const asked = () => first;
// Safari clears what a page has kept when it has not been opened for a week of use; apps on the Home Screen are spared
const safari = /^Apple/.test(navigator.vendor) && !navigator.standalone;
export const SAVE = { none: '', own: '', fades: safari ? '在 Safari 裡，一個星期沒打開也會被自動清掉。' : '' };
export const TEXT = {
  none: '這個瀏覽器不能連線對戰。用 Safari 或 Chrome 打開這個網址再試。',
  lost: '連不上網路。確認網路正常後，按「重新連線」。',
  alone: '房間裡只有你。按「邀請朋友」把連結傳給他，他點開就會進到這個房間。',
  fast: '螢幕是 120Hz 的 iPhone 和 iPad 要跑滿，先到系統的「設定 → App → Safari → 進階 → 功能旗標」，關掉「Prefer Page Rendering Updates near 60fps」，再把 Safari 關掉重開。',
  more: '<a href="https://github.com/gpbrian6969/gpbrian6969.github.io" target="_blank" rel="noopener">程式碼與授權條款</a>',
};
const $ = id => document.getElementById(id), valid = n => Number.isInteger(n) && n >= 1000 && n <= 9999, SEEK = 9000;

export function setup(app, store) {
  const N = app.net, box = $('roomno'), asked = +new URLSearchParams(location.search).get('room'); let looking = valid(asked); // someone should already be in there: a friend's link, or a number typed in
  N.no = looking ? asked : valid(store.get('room', 0)) ? store.get('room', 0) : 1000 + Math.floor(Math.random() * 9000); store.set('room', N.no); if (looking) app.cfg.mode = 'net';

  // ---- the room number
  const enter = no => { if (no === N.no && N.status === 'in') return; looking = true; N.no = no; store.set('room', no); N.open(no); app.drawMenu(); };
  box.addEventListener('focus', () => box.select()); box.addEventListener('blur', () => { box.value = N.no; });
  for (const e of [box, $('myname')]) e.addEventListener('blur', () => scrollTo(0, 0)); // iPhones push the page up for the keyboard and may leave it there
  box.addEventListener('input', () => { const t = box.value.normalize('NFKC').replace(/\D/g, '').replace(/^0+/, '').slice(0, 4); if (t !== box.value) box.value = t; if (t.length === 4) { enter(+t); box.blur(); } });
  box.addEventListener('keydown', e => { if (e.key === 'Enter') box.blur(); });
  app.seeking = () => looking && N.status === 'in' && N.members.length < 2 && !N.base?.trouble && N.clock() - N.inT < SEEK;
  app.away = () => {
    const t = N.base?.trouble; if (t === 'net') return '找到房間裡的人，但兩邊的網路接不起來。其中一個人換個網路（Wi-Fi 換行動網路，或反過來）再試一次。'; if (t === 'full') return '這個房間已經有 8 個人，換一個房號。';
    return app.seeking() ? `正在找 ${N.no} 號房裡的人` : looking ? `${N.no} 號房現在沒有別人。請朋友把遊戲開在同一個房號，連上就會出現。` : null;
  };
  setInterval(() => { if (app.state === 'menu' && app.cfg.mode === 'net' && N.members.length < 2) app.drawMenu(); }, 1000);

  // ---- the address always leads back to where you are, so it can be passed on or opened again
  let shown = ''; const draw = app.drawMenu.bind(app); app.drawMenu = () => {
    if (N.members.length > 1) looking = false; draw(); if (document.activeElement !== box) box.value = N.no; const u = new URL('./', location.href); if (app.cfg.mode === 'net') u.searchParams.set('room', N.no);
    if (u.href !== shown) { shown = u.href; try { history.replaceState(null, '', u); } catch { } }
  };
  const link = () => { const u = new URL('./', location.href), t = app.terms().tr; u.searchParams.set('room', N.no); if (t) u.searchParams.set('t', CIRCUITS[t].id); u.searchParams.set('openExternalBrowser', 1); return u.href; }; // the last one asks LINE to use the real browser
  $('invite').addEventListener('click', async () => {
    const url = link(); // only the link: some apps send either the words or the link when they are given both
    if (navigator.share && matchMedia('(pointer:coarse)').matches) try { return await navigator.share({ title: '5.891 賽車', url }); } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); app.ui.toast('連結已複製，貼給朋友', 3000); } catch { app.sheet('邀請朋友', `<p>把這個網址傳給朋友：</p><p class="link">${url.replace(/&/g, '&amp;')}</p>`, [['完成', () => app.close(), 1]]); app.sheetBack = () => app.close(); }
  });

  // the browser is asked not to throw the progress away when space runs short (Firefox would put that question to the player)
  if (!/Firefox/.test(navigator.userAgent)) $('start').addEventListener('click', () => { navigator.storage?.persist?.().catch(() => { }); }, { once: true });

  // ---- full screen. iPhones only do that for pages opened from the Home Screen.
  const F = $('bfull'), root = document.documentElement, own = navigator.standalone || matchMedia('(display-mode:standalone),(display-mode:fullscreen)').matches, apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), can = !apple && !!document.fullscreenEnabled, android = /Android/.test(navigator.userAgent);
  const full = () => root.requestFullscreen({ navigationUI: 'hide' }).catch(() => { }); F.hidden = own || !(apple || can);
  // while that page is open, its address holds the save code: an icon made now opens the game with it. The manifest would send the icon to the plain address
  const note = document.querySelector('link[rel=manifest]'), carry = url => { try { if (url) { note?.remove(); history.replaceState(null, '', url); shown = ''; } else if (note && !note.isConnected) document.head.append(note); } catch { } };
  addEventListener('hashchange', () => { const h = inLink(); if (h && app.state === 'menu') app.saves.fetch(h); });
  F.addEventListener('click', () => {
    if (can) return document.fullscreenElement ? document.exitFullscreen() : full();
    const c = app.saves.side.code, K = app.saves.home, done = () => { carry(''); app.close(); app.drawMenu(); }; carry(c && K ? K.link(c) : '');
    app.sheet('全螢幕玩', `<ol class="steps"><li>用 Safari 開這一頁，按分享鈕。沒看到分享鈕就先按「⋯」。</li><li>選「加入主畫面」。</li><li>從主畫面的圖示打開遊戲，網址列就不會出現。</li></ol><p class="credit">從主畫面打開的遊戲會另外存一份進度。${c ? `要接著玩現在的進度，第一次打開時按「載入」。沒有出現的話，到「存檔」輸入 ${c.match(/.{4}/g).join('-')}。` : '要接著玩現在的進度，先到「存檔」開啟雲端存檔。'}</p>`, [['完成', done, 1]]); app.sheetBack = done;
  });
  if (android && can && !own) $('start').addEventListener('click', () => { if (!document.fullscreenElement) full(); });
}
