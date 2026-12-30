// Shared state, DOM handles, demo mode and small helpers used by every view.
// Classic script sharing the page's global scope (see index.html for the load order).
'use strict';

// Voice-note icon (microphone) shown for audio-only media
const AUDIO_ICON_SVG = `<svg class="audio-icon" viewBox="0 0 24 24" fill="currentColor" aria-label="Audio">
  <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z"/>
  <path d="M19 11a1 1 0 1 0-2 0 5 5 0 0 1-10 0 1 1 0 1 0-2 0 7 7 0 0 0 6 6.92V21a1 1 0 1 0 2 0v-3.08A7 7 0 0 0 19 11z"/>
</svg>`;

// ── State ───────────────────────────────────────────────────────────────────
let allGroups   = [];
const _mediaCache = {}; // source -> groups, so re-visiting a tab is instant
let flatItems   = [];   // aligned with rendered idx values
let filtGroups  = [];
let lbIdx       = -1;
let selecting   = false;
let chosen      = new Set();
let _metaGen    = 0;

// ── Search / nav ──────────────────────────────────────────────────────────────
const _months = m => Array.from({ length: 12 }, (_, i) => new Date(2024, i, 15).toLocaleDateString(LOCALE, { month: m }));
const MONTHS_SHORT = LANG === 'fr' ? ['Janv','Févr','Mars','Avr','Mai','Juin','Juil','Août','Sept','Oct','Nov','Déc'] : _months('short');

// ── DOM ─────────────────────────────────────────────────────────────────────
const $main    = document.getElementById('main-content');
const $scroll  = document.getElementById('content');   // the one shared scroller
const _scroll  = {};                                    // remembered scrollTop per view
const $search  = document.getElementById('search-input');
const $lb      = document.getElementById('lightbox');
const $lbWrap  = document.getElementById('lb-wrap');
let $lbSlide   = document.getElementById('lb-slide');   // the current one of the viewer's 3 slides (lightbox.js)
const $lbClose = document.getElementById('lb-close');
const $lbDl    = document.getElementById('lb-dl');
const $selBar  = document.getElementById('sel-bar');
const $selCnt  = document.getElementById('sel-count');
const $selCancel = document.getElementById('sel-cancel');
const $chatsView = document.getElementById('chats-view');

// ── Active source (tab) ────────────────────────────────────────────────────
let currentSource = 'memories';
let currentView   = 'list';
let appImporting  = false;  // an import is running → empty views say "coming", not "none found"
let listSource    = null;   // which source is currently rendered in the list view
                            // (map/stats tabs mutate currentSource, so we can't trust it)

const sourceTitles = { memories: t('Aucun souvenir trouvé'), chat: t('Aucun média trouvé') };
const sourceLoading = { memories: t('Chargement des souvenirs…'), chat: t('Chargement des médias…') };
const sourceSearchPh = {
  memories: t('Rechercher dans les souvenirs…'),
  chat:     t('Rechercher dans les médias…'),
};

// Search bar shows only on Chat Media; memories navigate via the scrubber, map/stats/chats have none.
function syncSearchBar() {
  const el = document.querySelector('.search-wrap');
  if (el) el.style.display = (currentView === 'list' && currentSource === 'chat') ? '' : 'none';
  syncMemSeg();
}

// Mes Souvenirs has two sub-views, like a conversation (Messages | Stats): the grid
// and the stats dashboard (formerly the Rétro tab). memView is remembered across tabs.
let memView = 'list';   // list | stats
function syncMemSeg() {
  const el = document.getElementById('mem-seg');
  if (!el) return;
  const on = currentSource === 'memories' && (currentView === 'list' || currentView === 'stats');
  el.style.display = on ? '' : 'none';
  el.querySelectorAll('[data-memview]').forEach(b => b.classList.toggle('on', b.dataset.memview === memView));
}

// ── Demo mode ────────────────────────────────────────────────────────────────
// Served without the Python backend (e.g. the public web demo), the app reads
// precomputed JSON + static images from ./demo/ (built by build_demo.py). DEMO
// turns on automatically the first time an API call can't be reached.
let DEMO = (typeof window !== 'undefined' && window.MEMORA_DEMO === true) || /[?&]demo\b/.test(location.search);
const DEMO_BASE = 'demo';
async function getJSON(apiPath, demoName) {
  if (!DEMO) {
    // Inside the app (desktop or phone) a failed call is an error, retried on the next refresh: never
    // the demo, which would send every later call to demo/*.json (absent: "HTTP 404" until a reload).
    const inApp = !!(window.pywebview || window.MEMORA_NATIVE);
    let r;
    try { r = await fetch(apiPath); } catch (e) { if (inApp) throw e; DEMO = true; }
    if (r && r.ok) return await r.json();
    if (r && inApp) throw await httpError(r);
    DEMO = true;
  }
  const r = await fetch(DEMO_BASE + '/' + demoName);
  if (!r.ok) throw await httpError(r);
  return await r.json();
}
const _enc = path => path.split('/').map(encodeURIComponent).join('/');

// ── Helpers ─────────────────────────────────────────────────────────────────
// The mobile app (mobile/app) sets window.MEMORA_NATIVE: files are read from the phone's
// library folder instead of the desktop server.
function murl(path) {
  if (window.MEMORA_NATIVE) return window.MEMORA_NATIVE.mediaUrl(currentSource, path);
  return DEMO ? DEMO_BASE + '/img/' + currentSource + '/' + _enc(path)
              : '/media/' + currentSource + '/' + _enc(path);
}

// ── Thumbnail URL (server-generated, or static in demo) ──────────────────────
function thumbUrl(path) {
  if (window.MEMORA_NATIVE) return window.MEMORA_NATIVE.thumbUrl(currentSource, path);
  return DEMO ? DEMO_BASE + '/thumb/' + currentSource + '/' + _enc(path) + '.jpg'
              : '/thumb/' + currentSource + '/' + _enc(path) + '?v=2';   // kept a year by the browser: new number when the thumbnails change (1 = square; also in mobile remote.ts)
}

function fmtDate(d) {
  const dt   = new Date(d + 'T12:00:00');
  const now  = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const that = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const diff = Math.round((base - that) / 86400000);
  if (diff === 0) return t("Aujourd'hui");
  if (diff === 1) return t('Hier');
  if (diff < 7)  return dt.toLocaleDateString(LOCALE, { weekday: 'long' });
  return dt.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
}

// ── Formatting helpers ──────────────────────────────────────────────────────
const flagEmoji = cc => cc && cc.length === 2
  ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : '🏳️';
const MONTHS3 = _months('narrow');
// the export's owner is called « Moi » by the server (data, also compared); every other name is shown as it is
const nameOf = n => n === 'Moi' ? t('Moi') : n;
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// ── Errors ───────────────────────────────────────────────────────────────────
// Never a bare "HTTP 503": the knocked-out ghost (img/error.svg), WHAT failed (the caller says it), WHERE it
// comes from in plain words (from the status and the server's { error }: "no library", "Serveur injoignable",
// "code", a Node/SQLite code), a retry, and the technical detail behind « Détails » for support.
async function httpError(r) {
  let d = null;
  try { d = await r.json(); } catch { /* no JSON body */ }
  const why = d && typeof d.error === 'string' ? d.error : '';
  return Object.assign(new Error('HTTP ' + r.status + (why ? ' · ' + why : '')), { status: r.status, why });
}
function errInfo(e) {
  console.warn('[memorizzz]', e);
  const s = (e && e.status) || 0, why = (e && (e.why || e.message)) || '';
  const phone = !!window.MEMORA_NATIVE;
  if (!s && e instanceof TypeError && /fetch|load failed|network/i.test(why) || /injoignable/i.test(why))
    return phone
      ? [tr('Ordinateur injoignable'), tr('Ton téléphone n’arrive pas à joindre l’ordinateur qui partage ta bibliothèque. Vérifie qu’il est allumé, que Memorizzz y est ouvert et que vous êtes sur le même Wi-Fi (ou Tailscale).')]
      : [tr('Memorizzz ne répond plus'), tr('Le moteur qui lit ta bibliothèque s’est arrêté. Relance l’application.')];
  if (/no library/i.test(why))
    return [tr('Bibliothèque introuvable'), tr('Le dossier de ta bibliothèque n’est plus là. S’il est sur un disque externe, rebranche-le.')];
  if (s === 401) return [tr('Code d’accès changé'), tr('Le code d’accès de l’ordinateur a changé. Saisis le nouveau dans Réglages › Bibliothèque.')];
  if (s === 403) return [tr('Accès refusé'), tr('L’ordinateur refuse la connexion : l’accès depuis le téléphone y est peut-être désactivé (Réglages › Accès depuis le téléphone).')];
  if (s === 429) return [tr('Trop d’essais'), tr('Trop d’essais avec un mauvais code. Réessaie dans une minute.')];
  if (s === 404) return [tr('Fichier introuvable'), tr('Ce fichier n’est plus dans ta bibliothèque : il a peut-être été déplacé ou supprimé.')];
  if (/ENOENT/.test(why)) return [tr('Fichier introuvable'), tr('Un fichier ou dossier de ta bibliothèque a disparu. Si elle est sur un disque externe, vérifie qu’il est bien branché.')];
  if (/EACCES|EPERM/.test(why)) return [tr('Accès au dossier refusé'), tr('Memorizzz n’a pas le droit de lire le dossier de ta bibliothèque. Vérifie ses autorisations.')];
  if (/ENOSPC/.test(why)) return [tr('Disque plein'), tr('Le disque est plein. Libère de la place puis réessaie.')];
  if (/EIO|ENXIO|ENODEV|EBUSY|ETIMEDOUT/.test(why)) return [tr('Disque injoignable'), tr('Le disque de ta bibliothèque ne répond pas : débranché ou en veille ?')];
  if (/SQLITE_CORRUPT|SQLITE_NOTADB|malformed/i.test(why)) return [tr('Base abîmée'), tr('La base des conversations est abîmée. Réimporte ton export pour la reconstruire.')];
  return [tr('Erreur de lecture'), tr('Memorizzz a rencontré un problème en lisant ta bibliothèque. Réessaie, et si ça recommence, relance l’application.')];
}
const errText = e => errInfo(e)[0];
function showError(el, e, retry, what = tr('Le chargement a échoué')) {
  const text = errInfo(e)[1], detail = esc(e && e.message || String(e));
  el.innerHTML = `<div class="state-view err-view"><div class="err-ghost"></div><b>${what}</b><span>${text}</span>` +
    (retry ? tr('<button type="button" class="err-retry">Réessayer</button>') : '') +
    tr`<details><summary>Détails</summary><code>${detail}</code></details></div>`;
  if (retry) el.querySelector('.err-retry').onclick = retry;
}
// Media duration: 7 → "0:07", 754 → "12:34", 3725 → "1:02:05" ('' when unknown)
function fmtDur(s) {
  if (!s || !isFinite(s)) return '';
  s = Math.max(1, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
function fmtFR(d) { return new Date(d + 'T12:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }); }
// Whole years from a date (Date, ms or ISO string) to today: "9 ans", "1 an", "moins d’un an"
function fmtAge(d) {
  const a = new Date(d), b = new Date();
  const y = b.getFullYear() - a.getFullYear() - (b.getMonth() * 32 + b.getDate() < a.getMonth() * 32 + a.getDate() ? 1 : 0);
  return y < 1 ? tr('moins d’un an') : y === 1 ? tr('1 an') : tr`${y} ans`;
}

// ── Drag to scroll the horizontal rows with a mouse ──────────────────────────
// On a PC the rows (souvenirs carousel, chat filters, Rétro calendar, stats tables) hide their
// scrollbar and a wheel scrolls vertically: press and drag left / right. A drag past a few pixels
// doesn't open the card under the pointer; a plain click still does. Touch keeps its own swipe.
(function () {
  const ROWS = '.souvenirs, .ch-kinds, .rt-cal, .ch-table-wrap';
  let row = null, id = null, x0 = 0, left0 = 0, moved = false, eatClick = false;
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const r = e.target.closest(ROWS);
    if (!r || r.scrollWidth <= r.clientWidth + 1) return;
    row = r; id = e.pointerId; x0 = e.clientX; left0 = r.scrollLeft; moved = false;
  });
  document.addEventListener('pointermove', e => {
    if (!row || e.pointerId !== id) return;
    const dx = e.clientX - x0;
    if (!moved) {
      if (Math.abs(dx) < 6) return;
      moved = true; row.classList.add('drag-scrolling');
      try { row.setPointerCapture(id); } catch (err) {}
    }
    row.scrollLeft = left0 - dx;
  });
  const end = e => {
    if (!row || (e && e.pointerId !== id)) return;
    row.classList.remove('drag-scrolling');
    if (moved) { eatClick = true; setTimeout(() => { eatClick = false; }, 60); }
    row = null; id = null;
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('click', e => { if (eatClick) { e.preventDefault(); e.stopPropagation(); eatClick = false; } }, true);
  document.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest(ROWS)) e.preventDefault(); });
})();
