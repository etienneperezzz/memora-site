// Tab bar: switches between the list (Mes Souvenirs has a Souvenirs | Stats switch), map and chats views.
// Classic script sharing the page's global scope (see index.html for the load order).
'use strict';

// ── Tab indicator ────────────────────────────────────────────────────────────
const TAB_CAPTIONS = {
  memories: tr('Tous tes souvenirs Snapchat, triés par jour, du plus récent au plus ancien.'),
  chat:     tr('Les photos et vidéos échangées en conversation, rassemblées au même endroit.'),
  map:      tr('Chaque souvenir replacé sur la carte, là où tu l’as vécu.'),
  chats:    tr('Tes conversations comme dans Snapchat : photos, vidéos et vocaux à leur place, et leurs stats.'),
  stats:    tr('Ta vie Snapchat en chiffres : photos, vidéos, lieux et calendrier d’activité.'),
};
function updateTabCaption(tab) {
  const cap = document.getElementById('tab-caption');
  if (!cap) return;
  const view = tab.dataset.view;
  const key = view === 'map' ? 'map' : view === 'chats' ? 'chats'
    : (tab.dataset.source || 'memories') === 'memories' && !view && memView === 'stats' ? 'stats'
    : (tab.dataset.source || 'memories');
  cap.textContent = t(TAB_CAPTIONS[key] || '');
}

function initTabs() {
  // web demo: the Chats tab shows made-up conversations; hidden when the build has none
  // (a demo built from a real library never publishes its chats)
  if (DEMO) fetch(DEMO_BASE + '/chats.json', { method: 'HEAD' })
    .then(r => { if (!r.ok) throw 0; })
    .catch(() => document.querySelector('.tab[data-view="chats"]')?.remove());
  const tabs = document.querySelectorAll('.tab');
  const ind  = document.getElementById('tab-indicator');
  if (DEMO) document.getElementById('app').classList.add('demo');

  function move(tab, animate) {
    if (!animate) {
      ind.style.transition = 'none';
      requestAnimationFrame(() => { ind.style.transition = ''; });
    }
    ind.style.width     = tab.offsetWidth + 'px';
    ind.style.transform = `translateX(${tab.offsetLeft}px)`;
  }

  tabs.forEach(t => t.addEventListener('click', () => {
    const view = t.dataset.view || 'list';
    const nextSource = t.dataset.source || 'memories';
    if (t.classList.contains('active') && view === currentView && nextSource === currentSource) return;
    _scroll[currentView] = $scroll.scrollTop;   // remember where we were
    voiceStop();                                // a voice note doesn't follow you to another tab
    tabs.forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    move(t, true);
    updateTabCaption(t);
    currentView = view;
    if (view === 'map') {
      currentSource = nextSource;          // map media URLs resolve via currentSource
      showMapView();
      return;
    }
    if (view === 'chats') {
      currentSource = nextSource;          // chat media URLs (thumbnails, voice notes, lightbox)
      showChatsView();
      return;
    }
    if (nextSource === 'memories' && memView === 'stats') {   // Mes Souvenirs, back on its Stats view
      currentView = 'stats';
      currentSource = nextSource;
      showStatsView();
      $scroll.scrollTop = _scroll.stats || 0;   // restore (or top), not the list's stale offset
      return;
    }
    currentSource = nextSource;          // keep in sync like the map/chats/stats paths,
                                         // so showListView() shows the search bar for the right source
    showListView();
    $scroll.scrollTop = _scroll.list || 0;
    // Reload when the list isn't already showing this source. Compare against
    // what's actually rendered (listSource), not currentSource — the map/stats
    // tabs overwrite currentSource, which used to make this guard skip wrongly
    // and leave the previous source's media on screen.
    if (listSource !== nextSource) {
      $search.value = '';
      $search.placeholder = sourceSearchPh[currentSource] || $search.placeholder;
      load();
    }
  }));

  const active = document.querySelector('.tab.active');
  if (active) { requestAnimationFrame(() => move(active, false)); updateTabCaption(active); }
  initTabLens();
}

// Liquid-glass style menu on touch: press and hold the bar → a magnifier lens over the item under
// the finger; sliding switches section live; lifting lands on the item under it. A quick tap is the
// normal click. Touch pointers only, so mouse use (desktop) is unchanged.
function initTabLens() {
  const row = document.getElementById('tabs-row');
  if (!row) return;
  const lens = document.createElement('div');
  lens.className = 'tab-lens';
  row.appendChild(lens);

  const HOLD_MS = 350, SLOP = 10;
  let timer = 0, pid = null, sx = 0, sy = 0, lensing = false, swallowUntil = 0;

  const tabAt = x => [...row.querySelectorAll('.tab')]
    .find(t => { const r = t.getBoundingClientRect(); return x >= r.left && x < r.right; });
  function showLens(tab) {
    if (!tab) return;
    const r = tab.getBoundingClientRect(), rr = row.getBoundingClientRect();
    lens.textContent = tab.dataset.label || tab.textContent;
    lens.style.left = (r.left + r.width / 2 - rr.left) + 'px';
    lens.classList.add('on');
  }
  function endLens() {
    clearTimeout(timer);
    if (lensing) swallowUntil = performance.now() + 400;   // the click that follows a lens gesture is not a tap
    lensing = false;
    lens.classList.remove('on');
  }

  row.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || e.target.closest('button')) return;
    pid = e.pointerId; sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => {
      lensing = true;
      row.setPointerCapture(pid);
      if (navigator.vibrate) navigator.vibrate(8);
      showLens(tabAt(sx));
    }, HOLD_MS);
  });
  row.addEventListener('pointermove', e => {
    if (e.pointerId !== pid) return;
    if (!lensing) {
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) clearTimeout(timer);
      return;
    }
    const t = tabAt(e.clientX);
    if (!t) return;
    if (!t.classList.contains('active')) t.click();   // switches the section under the finger
    showLens(t);
  });
  const release = e => {
    if (e.pointerId !== pid) return;
    if (lensing) {
      const t = tabAt(e.clientX);
      if (t && !t.classList.contains('active')) t.click();
    }
    endLens();
    pid = null;
  };
  row.addEventListener('pointerup', release);
  row.addEventListener('pointercancel', e => { if (e.pointerId === pid) { endLens(); pid = null; } });
  row.addEventListener('contextmenu', e => { if (lensing || timer) e.preventDefault(); });
  row.addEventListener('click', e => {
    if (performance.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);
}
