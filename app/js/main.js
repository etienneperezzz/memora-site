// Boot: refresh button, resize handling, language, first load.
// Classic script sharing the page's global scope (see index.html for the load order).
'use strict';

// ── Refresh (the button on a computer, a pull at the top of the view on a phone) ───
async function refreshView() {
  const btn = document.getElementById('refresh-btn');
  btn.classList.add('spinning');
  try {
    if (currentView === 'chats') { CH.list = null; CH.conv = null; showChatsView(); return; }
    if (currentView === 'stats') {   // Mes Souvenirs → Stats: recompute the dashboard only
      if (!DEMO) await fetch('/api/refresh?source=memories');
      delete _mediaCache.memories;
      _statsLoaded = false; showStatsView(); return;
    }
    if (!DEMO) await fetch('/api/refresh?source=' + encodeURIComponent(currentSource));
    delete _mediaCache[currentSource];   // force a real refetch
    _tripsData = null;                   // trips may have changed
    await load();
  } finally {
    btn.classList.remove('spinning');
  }
}
document.getElementById('refresh-btn').addEventListener('click', refreshView);

// Pull to refresh (touch): at the top of a list, the stats or the chats list, pull down; the logo's loader
// follows the finger and, released past PTR_AT px, stays while the view reloads.
(function () {
  const PTR_AT = 70;
  const ptr = document.createElement('div');
  ptr.id = 'ptr';
  document.body.appendChild(ptr);
  let y0 = null, pull = 0, busy = false;
  const can = () => !busy && $scroll.scrollTop <= 0 && !$lb.classList.contains('open') && !selecting
    && (currentView === 'list' || currentView === 'stats' || (currentView === 'chats' && !CH.conv));
  const show = (d, drag) => {
    ptr.classList.toggle('drag', drag);
    ptr.style.top = $scroll.getBoundingClientRect().top + 'px';
    ptr.style.opacity = String(Math.min(1, d / PTR_AT));
    ptr.style.transform = `translateY(${d - 58}px) scale(${0.6 + 0.4 * Math.min(1, d / PTR_AT)})`;
  };
  $scroll.addEventListener('touchstart', (e) => { y0 = can() && e.touches.length === 1 ? e.touches[0].clientY : null; pull = 0; }, { passive: true });
  $scroll.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    const dy = e.touches[0].clientY - y0;
    if (dy <= 0 || $scroll.scrollTop > 0) { if (pull) show(0, false); y0 = pull ? y0 : null; pull = 0; return; }
    pull = Math.min(110, dy * 0.5);
    show(pull, true);
  }, { passive: true });
  $scroll.addEventListener('touchend', async () => {
    if (y0 === null) return;
    y0 = null;
    if (pull < PTR_AT) { show(0, false); return; }
    busy = true;
    show(PTR_AT, false);
    try { await Promise.all([refreshView(), new Promise((r) => setTimeout(r, 1400))]); }   // at least one lasso pull
    finally { busy = false; show(0, false); }
  });
})();

// Column count/width change on resize → recompute reserved heights.
let _rzT = null;
window.addEventListener('resize', () => {
  clearTimeout(_rzT);
  _rzT = setTimeout(() => {
    if ($main.querySelector('.media-grid[data-gi]')) virtualize();
    if (!$scrub.hidden) positionScrubber();
  }, 200);
});

// ── Boot ─────────────────────────────────────────────────────────────────────
// Translate the static HTML tab labels + search placeholder (no-op when LANG=fr).
function applyLang() {
  if (LANG === 'fr') return;
  const lbl = { 0: 'Souvenirs', 2: 'Carte' };   // keep Chat Media + Rétro as-is
  document.querySelectorAll('.tab[data-tab]').forEach(tab => {
    const k = lbl[tab.dataset.tab];
    if (k) tab.textContent = t(k);
  });
  $search.placeholder = sourceSearchPh[currentSource] || $search.placeholder;
  document.documentElement.lang = LANG;
}
applyLang();
initTabs();
setupDelegation();
syncSearchBar();   // hidden on the default (memories) tab; shows on Chat Media
load();
