// Chats view: every conversation (groups and one-to-one) shown like the real chat,
// with its voice notes, media and snaps, plus a statistics sheet per conversation.
// Classic script sharing the page's global scope (see index.html for the load order).
'use strict';

const CH = {
  list: null,          // /api/chats payload
  filter: 'all',       // all | group | private
  sort: (() => { try { return localStorage.getItem('memora.chatSort') === 'messages' ? 'messages' : 'recent'; } catch (e) { return 'recent'; } })(),
                       // recent (last message first) | messages (most messages + snaps first)
  q: '',
  tab: 'list',         // list | stats (every conversation together)
  gstats: null,        // /api/chats/stats payload of the Stats tab
  conv: null,          // /api/chats/conversation payload of the open conversation
  view: 'messages',    // messages | stats
  find: '',            // text search inside the open conversation
  kind: 'all',         // message-type filter (see CH_KINDS)
  prep: null,          // rendering plan of the open conversation (see _chPrepare)
  media: [],           // lightbox items of the open conversation
  obs: null,
  listScroll: 0,
};

const CH_BLOCK = 120;                   // messages per virtualized block
const CH_GROUP_GAP = 15 * 60 * 1000;    // a new name header after 15 min of quiet
const CH_ME_COLOR = '#f23c57';          // Snapchat's red for "Moi"
const CH_COLORS = ['#3cb2e2', '#a77bf3', '#3ddc97', '#ffb347', '#ff7ad9', '#7ad1ff', '#c6e94b', '#ff9466'];
// Message-type categories of the stats, in a fixed order (validated dark palette)
const CH_CATS = [
  ['text', tr('Textes'), '#3987e5'], ['notes', tr('Vocaux'), '#d95926'], ['media', tr('Médias'), '#199e70'],
  ['snapsImage', tr('Snaps photo'), '#c98500'], ['snapsVideo', tr('Snaps vidéo'), '#d55181'],
  ['stickers', tr('Stickers et partages'), '#0ca30c'],
];
const CH_EVENTS = {
  STATUSCONVERSATIONCAPTURESCREENSHOT: tr('a fait une capture d’écran'),
  STATUSCONVERSATIONCAPTURERECORD: tr('a enregistré l’écran'),
  STATUSERASEDMESSAGE: tr('a supprimé un message'),
  STATUSERASEDSNAPMESSAGE: tr('a supprimé un snap'),
  STATUSSAVETOCAMERAROLL: tr('a enregistré un média dans sa pellicule'),
  STATUSSNAPSTICKERCUTOUTCAPTURE: tr('a fait un sticker à partir d’un snap'),
  STATUSPARTICIPANTADDED: tr('a ajouté quelqu’un au groupe'),
  STATUSPARTICIPANTREMOVED: tr('a retiré quelqu’un du groupe'),
  STATUSPARTICIPANTKICKED: tr('a exclu quelqu’un du groupe'),
  STATUSINVITELINKCHANGE: tr('a changé le lien d’invitation'),
  STATUSCALLMISSEDAUDIO: tr('appel audio manqué'),
  STATUSCALLMISSEDVIDEO: tr('appel vidéo manqué'),
};

// Message-type filters of a conversation: [key, label, test(message)].
// Photos / vidéos / vocaux = messages whose file is in the export (what can be seen).
const _chHas = (m, type) => m[4] && m[4].some(x => x && x[1] === type);
// friends.json "Source" ("added by qr code"…) → how you became friends (Stats of a one-to-one)
const CH_FRIEND_HOW = {
  'phone': tr('par numéro de téléphone'), 'qr code': tr('par QR code'), 'group chat': tr('depuis un groupe'),
  'added me back': tr('en retour'), 'username': tr('par nom d’utilisateur'), 'suggested': tr('par suggestion'),
  'mention': tr('par mention'), 'deep link': tr('via un lien partagé'), 'shared username': tr('via un lien partagé'),
  'shared story': tr('via un lien partagé'), 'display name': tr('par recherche'), 'official story search': tr('par recherche'),
  'spotlight': tr('depuis Spotlight'),
};
const CH_PENCIL = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';

const CH_CAMERA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>';

// compact tools: a magnifier that opens the search field, a « filter / sort » icon that opens a menu
const CH_ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>';
const CH_ICON_SORT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>';
function _chCloseMenus() {
  document.querySelectorAll('.ch-menu').forEach(m => { m.hidden = true; });
  document.querySelectorAll('[data-pop]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}
// a dot on the menu icon while a filter is on
function _chDots() {
  document.querySelectorAll('[data-pop=list],[data-pop=conv]').forEach(b => b.classList.toggle('dot',
    b.dataset.pop === 'list' ? CH.filter !== 'all' : CH.kind !== 'all'));
}
// every [data-pop] icon of the page (Chats, Chat Media) opens the .ch-menu right after it;
// a choice in a menu, or a tap elsewhere, closes it
document.addEventListener('click', e => {
  const pop = e.target.closest('[data-pop]');
  if (pop) {
    const menu = pop.nextElementSibling, open = menu.hidden;
    _chCloseMenus();
    menu.hidden = !open;
    pop.setAttribute('aria-expanded', String(open));
    return;
  }
  if (!e.target.closest('.ch-menu input, .ch-menu select')) _chCloseMenus();
});

const CH_KINDS = [
  ['all', tr('Tout'), () => true],
  ['text', tr('Textes'), m => (m[2] === 'TEXT' || m[2] === 'NONPARTICIPANTBOTRESPONSE') && !!m[3]],
  ['photo', tr('Photos'), m => _chHas(m, 'image')],
  ['video', tr('Vidéos'), m => m[2] !== 'NOTE' && _chHas(m, 'video')],
  ['audio', tr('Vocaux'), m => m[2] === 'NOTE' && m[4] && m[4].some(Boolean)],
  ['snap', tr('Snaps'), m => m[2].startsWith('SNAP')],
];

const _chNum = n => (n || 0).toLocaleString(LOCALE);
function _chDur(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return `${sec} s`;
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : tr`${m} min`;
}
const _chTime = ts => new Date(ts).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
const _chDay = ts => new Date(ts).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const _chDateShort = ts => new Date(ts).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
const _chIso = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function _chAgo(ts) {
  const days = Math.floor((Date.now() - ts) / 864e5);
  if (days < 1) return _chTime(ts);
  if (days < 7) return new Date(ts).toLocaleDateString(LOCALE, { weekday: 'short' });
  return _chDateShort(ts);
}
function _chKindLabel(kind) {
  return ({ TEXT: tr('Message'), NOTE: tr('🎤 Message vocal'), MEDIA: tr('📷 Média'), SNAP_IMAGE: tr('📸 Snap'),
            SNAP_VIDEO: tr('🎥 Snap vidéo'), STICKER: tr('Sticker'), SHARE: tr('↗ Partage'), SHARESAVEDSTORY: '↗ Story',
            LOCATION: tr('📍 Position'), NONPARTICIPANTBOTRESPONSE: 'My AI' })[kind] || '';
}

// ── view switching ───────────────────────────────────────────────────────────
function showChatsView() {
  document.getElementById('main-content').style.display = 'none';
  $mapView.style.cssText = 'display:none';
  $statsView.style.display = 'none';
  document.querySelector('.search-wrap').style.display = 'none';
  $souv.style.display = 'none';
  $scrub.hidden = true;
  $chatsView.style.display = 'block';
  syncMemSeg();
  if (!CH.list && !CH.conv) loadChatList();   // (a conversation left open stays open)
  else requestAnimationFrame(() => { $scroll.scrollTop = _scroll.chats || 0; });
}

// API in the app, static files in the web demo (demo/chats.json, demo/chats/conv_<id>.json,
// demo/chats/stats_<id>.json, written by build_demo.py from made-up conversations).
// Not getJSON(): a failed chats call must not switch the whole app to demo mode.
async function _chGet(api, demoFile) {
  const r = await fetch(DEMO ? DEMO_BASE + '/' + demoFile : api);
  if (!r.ok) throw await httpError(r);
  const d = await r.json();
  if (Array.isArray(d.people)) for (const p of d.people) p.name = nameOf(p.name);
  return d;
}

// ── conversation list ────────────────────────────────────────────────────────
function loadChatList() {   // one fetch at a time, whoever asks
  if (!CH.loading) CH.loading = _loadChatList().finally(() => { CH.loading = null; });
  return CH.loading;
}

async function _loadChatList() {
  _chTopBar(false);
  $chatsView.innerHTML = tr`<div class="state-view"><div class="spinner"></div><span>Chargement des conversations…</span></div>`;
  CH.gstats = null;
  try {
    CH.list = await _chGet('/api/chats', 'chats.json');
  } catch (e) {
    showError($chatsView, e, loadChatList, tr('Impossible d’afficher tes conversations'));
    return;
  }
  renderChatList();
}

function renderChatList() {
  _chTopBar(false);
  const d = CH.list;
  if (!d.available || !d.conversations.length) {
    $chatsView.innerHTML = tr`<div class="ch-empty">
      <b>Pas encore de conversations</b>
      Pour les retrouver ici, demande à Snapchat un export qui inclut l’<b>historique des discussions</b>
      (case « Chats » cochée), puis ajoute-le avec le bouton <b>+</b>.</div>`;
    return;
  }
  const t = d.totals;
  $chatsView.innerHTML = tr`
    <div class="ch-tools">
      <div class="ch-bar">
        <button class="ch-ico" data-search="ch-qbox" aria-label="Rechercher une conversation" aria-expanded="${!!CH.q}">${CH_ICON_SEARCH}</button>
        <div class="ch-seg" role="tablist">
          <button data-chtab="list">Conversations</button>
          <button data-chtab="stats">Stats</button>
        </div>
        <div class="ch-pop">
          <button class="ch-ico" data-pop="list" aria-label="Filtrer et trier" aria-expanded="false">${CH_ICON_SORT}</button>
          <div class="ch-menu" hidden>
            <div class="ch-mh">Afficher</div>
            ${[['all', tr('Toutes')], ['group', tr('Groupes')], ['private', tr('Privées')]].map(([k, l]) =>
              `<button class="ch-chip ch-opt${CH.filter === k ? ' on' : ''}" data-f="${k}">${l}</button>`).join('')}
            <div class="ch-mh">Trier</div>
            ${[['recent', tr('Récentes')], ['messages', tr('Plus de messages')]].map(([k, l]) =>
              `<button class="ch-opt${CH.sort === k ? ' on' : ''}" data-sort="${k}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="search-inner ch-qbox" id="ch-qbox"${CH.q ? '' : ' hidden'}><input type="text" id="ch-q" placeholder="Rechercher une conversation…" autocomplete="off" spellcheck="false" value="${esc(CH.q)}"></div>
      </div>
    </div>
    ${t.shownRows < t.allRows && !capBarOff() ? tr`<div class="cap-bar"><div class="t"><b>${_chNum(t.shownRows)} messages et snaps sur ${_chNum(t.allRows)}</b>
      <span>Ta version affiche les plus récents.</span><div class="m"><i style="width:${Math.max(2, t.shownRows / t.allRows * 100)}%"></i></div></div>
      <button id="ch-unlock">${window.memoraLic && window.memoraLic.plan === 'starter' ? tr('Passer à l’illimité') : tr('Tout débloquer')}</button>${CAP_X}</div>` : ''}
    <div id="ch-gstats"></div>
    <div id="ch-list"></div>`;
  const q = document.getElementById('ch-q');
  q.addEventListener('input', () => { CH.q = q.value; paintChatList(); });
  document.getElementById('ch-unlock')?.addEventListener('click', () => document.getElementById('lic-unlock')?.click());
  $chatsView.querySelectorAll('.ch-chip').forEach(b => b.addEventListener('click', () => {
    CH.filter = b.dataset.f;
    $chatsView.querySelectorAll('.ch-chip').forEach(x => x.classList.toggle('on', x === b));
    _chDots();
    paintChatList();
  }));
  $chatsView.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => {
    if (CH.sort === b.dataset.sort) return;
    CH.sort = b.dataset.sort;
    try { localStorage.setItem('memora.chatSort', CH.sort); } catch (e) {}
    $chatsView.querySelectorAll('[data-sort]').forEach(x => x.classList.toggle('on', x === b));
    paintChatList();
  }));
  _chDots();
  paintChatList();
  _chShowTab();
}

// Conversations | Stats
function setChatTab(v) {
  if (v === CH.tab) return;
  CH.tab = v;
  const back = CH.tabScroll || 0;
  CH.tabScroll = $scroll.scrollTop;
  _chShowTab();
  $scroll.scrollTop = back;
}
function _chShowTab() {
  const st = CH.tab === 'stats';
  $chatsView.querySelectorAll('[data-chtab]').forEach(b => b.classList.toggle('on', b.dataset.chtab === CH.tab));
  $chatsView.querySelector('.ch-tools').classList.toggle('st', st);
  document.getElementById('ch-list').hidden = st;
  document.getElementById('ch-gstats').hidden = !st;
  if (st) renderGlobalStats();
}

function paintChatList() {
  const q = CH.q.toLowerCase().trim();
  const convs = CH.list.conversations.filter(c =>
    (CH.filter === 'all' || (CH.filter === 'group') === c.group) && (!q || c.title.toLowerCase().includes(q)));
  // the server sends them most recent first; "Plus de messages" = the count shown on each row
  if (CH.sort === 'messages') convs.sort((a, b) => (b.messages + b.snaps) - (a.messages + a.snaps) || b.last - a.last);
  const $l = document.getElementById('ch-list');
  if (!convs.length) { $l.innerHTML = tr('<div class="ch-none">Aucune conversation</div>'); return; }
  $l.innerHTML = convs.map(c => {
    const prev = c.lastText ? esc(c.lastText) : esc(_chKindLabel(c.lastKind) || '');
    const who = c.lastFrom ? esc(c.lastFrom) + COLON : (c.lastKind && !c.lastKind.startsWith('STATUS') ? tr('Toi') + COLON : '');
    return `<button class="ch-row" data-id="${esc(c.id)}">
      ${_chAvatar(c)}
      <span class="ch-main">
        <span class="ch-title">${esc(c.title)}</span>
        <span class="ch-prev">${who}${prev}</span>
      </span>
      <span class="ch-meta"><span>${_chAgo(c.last)}</span><small>${_chNum(c.messages + c.snaps)}</small></span>
    </button>`;
  }).join('');
}

$chatsView.addEventListener('click', _chClick);
function _chClick(e) {
  const top = e.target.closest('[data-chtab]');
  if (top) { setChatTab(top.dataset.chtab); return; }
  const row = e.target.closest('.ch-row, .ch-top');
  if (row) { openConversation(row.dataset.id); return; }
  if (e.target.closest('#ch-back')) { closeConversation(); return; }
  const ren = e.target.closest('[data-rename]');
  if (ren) { _chRename(ren); return; }
  const look = e.target.closest('[data-look]');
  if (look) { _chPickLook(look.dataset.look); return; }
  const unlook = e.target.closest('[data-unlook]');
  if (unlook) { _chSetLook(unlook.dataset.unlook, ''); return; }
  if (e.target.closest('[data-pop]')) return;   // the page-wide handler above
  const sb = e.target.closest('[data-search]');
  if (sb) {   // the magnifier opens the field; closing it clears the search
    const box = document.getElementById(sb.dataset.search), input = box.querySelector('input');
    box.hidden = !box.hidden;
    sb.setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) input.focus();
    else if (input.value) { input.value = ''; input.dispatchEvent(new Event('input')); }
    return;
  }
  const tab = e.target.closest('[data-chview]');
  if (tab) { setConvView(tab.dataset.chview); return; }
  const kindBtn = e.target.closest('[data-kind]');
  if (kindBtn) {
    CH.kind = kindBtn.dataset.kind;
    document.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('on', b === kindBtn));
    _chDots();
    if (CH.view !== 'messages') setConvView('messages'); else renderMessages();
    return;
  }
  const th = e.target.closest('[data-mi]');
  if (th) { flatItems = CH.media; openLb(+th.dataset.mi, false, null, () => document.querySelector(`.ch-thumb[data-mi="${lbIdx}"]`)); }
}

// the conversation's picture, else its initial
function _chAvatar(c) {
  return `<span class="ch-av${c.group ? ' grp' : ''}">${c.icon ? `<img src="${esc(c.icon)}" alt="">`
    : c.group ? '👥' : esc([...c.title.trim()][0] || '?').toUpperCase()}</span>`;
}

// ── one conversation ─────────────────────────────────────────────────────────
async function openConversation(id) {
  voiceStop();
  CH.listScroll = $scroll.scrollTop;
  _chTopBar(false);
  $chatsView.innerHTML = tr`<div class="state-view"><div class="spinner"></div><span>Ouverture de la conversation…</span></div>`;
  try {
    CH.conv = await _chGet('/api/chats/conversation?id=' + encodeURIComponent(id),
                           'chats/conv_' + encodeURIComponent(id) + '.json');
  } catch (e) {
    showError($chatsView, e, () => openConversation(id), tr('Impossible d’ouvrir cette conversation'));
    return;
  }
  CH.view = 'messages';
  CH.find = '';
  CH.kind = 'all';
  renderConversation();
}

function closeConversation() {
  voiceStop();   // leaving the conversation: no voice note keeps playing in the background
  if (CH.obs) { CH.obs.disconnect(); CH.obs = null; }
  CH.conv = null; CH.prep = null;
  if (!CH.list) { loadChatList().then(() => { $scroll.scrollTop = CH.listScroll; }); return; }   // a name changed
  renderChatList();
  requestAnimationFrame(() => { $scroll.scrollTop = CH.listScroll; });
}

function renderConversation() {
  const c = CH.conv;
  const people = c.people.filter((p, i) => i !== c.me).map(p => p.name);
  const sub = c.group ? tr`${people.length + 1} participants` : '@' + esc(c.people.find((p, i) => i !== c.me)?.u || '');
  // one-to-one: the id is the friend's username (in a group, tap a sender's name instead)
  const pencil = c.group || DEMO ? '' : tr`<button class="ch-rename" data-rename="${esc(c.id)}" title="Renommer" aria-label="Renommer">${CH_PENCIL}</button>`;
  $chatsView.innerHTML = tr`
    <div class="ch-head">
      <button class="ch-back" id="ch-back" aria-label="Retour aux conversations">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      </button>
      <div class="ch-pop ch-look">${_chLookHTML()}</div>
      <div class="ch-htxt"><div class="ch-htitle"><span class="ch-hname">${esc(c.title)}</span>${pencil}</div><div class="ch-hsub">${sub}</div></div>
      <div class="ch-ctools">
      <button class="ch-ico" data-search="ch-find" aria-label="Rechercher un message" aria-expanded="${!!CH.find}">${CH_ICON_SEARCH}</button>
      <div class="ch-pop">
        <button class="ch-ico" data-pop="conv" aria-label="Filtrer et aller à une date" aria-expanded="false">${CH_ICON_SORT}</button>
        <div class="ch-menu" hidden>
          <div class="ch-mh">Afficher</div>
          ${CH_KINDS.map(([k, l, test]) => {
            const n = k === 'all' ? 0 : c.messages.reduce((a, m) => a + (test(m) ? 1 : 0), 0);
            return k === 'all' || n ? `<button class="ch-opt${CH.kind === k ? ' on' : ''}" data-kind="${k}">${l}${n ? ` <small>${_chNum(n)}</small>` : ''}</button>` : '';
          }).join('')}
          <div class="ch-mh">Aller à une date</div>
          <label class="ch-opt ch-date"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Choisir une date
            <input type="date" id="ch-date" aria-label="Aller à une date"
                   min="${_chIso(c.messages[0]?.[0] || Date.now())}" max="${_chIso(c.messages[c.messages.length - 1]?.[0] || Date.now())}"></label>
        </div>
      </div>
      </div>
      <div class="ch-seg" role="tablist">
        <button data-chview="messages" class="${CH.view === 'messages' ? 'on' : ''}">Messages</button>
        <button data-chview="stats" class="${CH.view === 'stats' ? 'on' : ''}">Stats</button>
      </div>
      <div class="ch-find" id="ch-find"${CH.find ? '' : ' hidden'}>
        <div class="search-inner"><input type="text" id="ch-find-q" placeholder="Rechercher un message…" autocomplete="off" spellcheck="false" value="${esc(CH.find)}"></div>
      </div>
    </div>
    <div id="ch-body"></div>`;
  _chTopBar(true);
  if (CH.view === 'stats') renderConvStats(); else renderMessages();
  _chDots();
  const fq = document.getElementById('ch-find-q');
  let fT = 0;
  fq.addEventListener('input', () => {
    clearTimeout(fT);
    fT = setTimeout(() => { CH.find = fq.value.trim(); if (CH.view !== 'messages') setConvView('messages'); else renderMessages(); }, 250);
  });
  const dateIn = document.getElementById('ch-date');
  // the field is invisible over its button: a tap opens the picker (iOS natively, elsewhere showPicker)
  dateIn.addEventListener('click', () => { try { dateIn.showPicker(); } catch (err) { /* not supported: native tap */ } });
  dateIn.addEventListener('change', e => {
    if (!e.target.value) return;
    _chCloseMenus();
    if (CH.view !== 'messages') setConvView('messages');
    jumpToDay(e.target.value);
  });
}

// Phone (mobile/app/src/shell.js): the open conversation's back arrow and tools go to the app's top bar.
function _chTopBar(on) {
  const top = document.getElementById('mz-top');
  if (!top) return;
  top.querySelectorAll('.mz-conv').forEach(x => x.remove());
  if (!on) return;
  const back = $chatsView.querySelector('.ch-back'), tools = $chatsView.querySelector('.ch-ctools');
  for (const x of [back, tools]) { x.classList.add('mz-conv'); x.addEventListener('click', _chClick); }
  top.prepend(back);
  top.insertBefore(tools, document.getElementById('settings-btn'));
}

// Touch: a swipe from left to right goes back to the list, the page following the finger.
(() => {
  let on = null, x = 0, y = 0, t0 = 0, dx = 0;   // on: null = not a swipe, false = not known yet, true = swiping
  const scrollsX = el => { for (; el && el !== $chatsView; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };
  const slide = (px, ms) => { $chatsView.style.transition = ms ? `transform ${ms}ms ease-out` : ''; $chatsView.style.transform = px ? `translateX(${px}px)` : ''; };
  $chatsView.addEventListener('touchstart', e => {
    on = CH.conv && e.touches.length === 1 && !e.target.closest('.vn, input, .ch-menu') && !scrollsX(e.target) ? false : null;
    x = e.touches[0].clientX; y = e.touches[0].clientY; t0 = e.timeStamp; dx = 0;
  }, { passive: true });
  $chatsView.addEventListener('touchmove', e => {
    if (on === null) return;
    dx = e.touches[0].clientX - x;
    const dy = Math.abs(e.touches[0].clientY - y);
    if (!on) {
      if (dx < -10 || (dy > 10 && dy * 1.5 > dx)) { on = null; return; }
      if (dx < 12) return;
      on = true;
    }
    if (e.cancelable) e.preventDefault();   // no vertical scroll meanwhile
    slide(Math.max(0, dx), 0);
  }, { passive: false });
  const end = e => {
    const go = on && e.type === 'touchend' && (dx > 110 || (dx > 40 && dx / (e.timeStamp - t0) > .5));
    if (on) slide(go ? $chatsView.offsetWidth : 0, 180);
    on = null;
    if (go) setTimeout(() => { slide(0, 0); if (CH.conv) closeConversation(); }, 180);
  };
  $chatsView.addEventListener('touchend', end);
  $chatsView.addEventListener('touchcancel', end);
})();

function setConvView(v) {
  if (v === CH.view) return;
  CH.view = v;
  $chatsView.querySelectorAll('[data-chview]').forEach(b => b.classList.toggle('on', b.dataset.chview === v));
  if (v === 'stats') renderConvStats(); else renderMessages();
}

function _chColor(i) {
  return i === CH.conv.me ? CH_ME_COLOR : CH_COLORS[(i - (i > CH.conv.me && CH.conv.me >= 0 ? 1 : 0)) % CH_COLORS.length];
}

// Nothing of these is exported when they weren't saved in the chat: such messages are not shown (the stats count them).
const CH_UNSAVED = new Set(['TEXT', 'NONPARTICIPANTBOTRESPONSE', 'NOTE', 'MEDIA']);

// Rendering plan: which messages show, where day separators and name headers go,
// and the lightbox list of every media file of the conversation.
function _chPrepare() {
  const msgs = CH.conv.messages;
  const rows = [];
  CH.media = [];
  const joined = new Set();   // joined clips already shown
  let prevDay = '', prevSender = -1, prevTs = 0;
  const q = CH.find.toLowerCase();
  const kindTest = (CH_KINDS.find(k => k[0] === CH.kind) || CH_KINDS[0])[2];
  for (const m of msgs) {
    const [ts, s, kind, content, media, saved] = m;
    if (CH.kind !== 'all' && !kindTest(m)) continue;
    if (!content && !media && CH_UNSAVED.has(kind)) continue;
    // a long video is sent as several snaps of 10 s: the joined clip shows once, on its first part
    if (!content && media && media.length && media.every(it => it && joined.has(it[0]))) continue;
    if (q && !(content && content.toLowerCase().includes(q))) continue;
    const day = _chIso(ts);
    const status = kind.startsWith('STATUS');
    const row = { m, dayBreak: day !== prevDay, header: false, mi: [] };
    if (!status) {
      row.header = row.dayBreak || s !== prevSender || ts - prevTs > CH_GROUP_GAP;
      prevSender = s; prevTs = ts;
    } else {
      prevSender = -1;
    }
    if (media) {
      for (const it of media) {
        if (!it) { row.mi.push(-1); continue; }
        if (joined.has(it[0])) { row.mi.push(-2); continue; }
        if (it[0].includes('_joined-')) joined.add(it[0]);
        row.mi.push(CH.media.length);
        CH.media.push({ path: it[0], type: kind === 'NOTE' ? 'audio' : it[1], date: day, d: it[2] || 0 });
      }
    }
    prevDay = day;
    rows.push(row);
  }
  return rows;
}

// Why a message's file is missing: before / after the period the media export covers.
function _chMissing(ts, what) {
  const r = CH.conv.mediaRange || {};
  const day = _chIso(ts);
  if (r.last && day > r.last) return tr`${what} plus récent que ton export de médias`;
  if (r.first && day < r.first) return tr`${what} plus ancien que ton export de médias`;
  return tr`${what} non inclus dans l’export`;
}

// A message's text, its web addresses as links (opened in the browser).
function _chText(s) {
  let h = '', at = 0;
  for (const m of s.matchAll(/(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    let url = m[0].replace(/[.,;:!?'’»…\]]+$/, '');   // the sentence's punctuation, not the address's
    while (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1);
    h += esc(s.slice(at, m.index)) + `<a href="${esc(/^www/i.test(url) ? 'https://' + url : url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
    at = m.index + url.length;
  }
  return `<div class="ch-text">${h}${esc(s.slice(at))}</div>`;
}

function _chMediaHTML(row) {
  const [, , kind, content, media] = row.m;
  const parts = [];
  row.mi.forEach((mi, k) => {
    if (mi === -2) return;
    if (mi === -1) {
      parts.push(`<span class="ch-ghost">${_chMissing(row.m[0], kind === 'NOTE' ? tr('🎤 Vocal') : kind.startsWith('SNAP') ? tr('Snap') : tr('📷 Média'))}</span>`);
      return;
    }
    const it = CH.media[mi];
    if (it.type === 'audio') {
      parts.push(voiceHTML(murl(it.path), false, it.d));
    } else {
      parts.push(tr`<button class="ch-thumb${it.type === 'video' ? ' vid' : ''}" data-mi="${mi}" aria-label="Ouvrir">
        <img src="${thumbUrl(it.path)}" loading="lazy" decoding="async" alt="">${it.type === 'video' && it.d ? `<span class="ch-dur">${fmtDur(it.d)}</span>` : ''}</button>`);
    }
  });
  if (content) parts.push(_chText(content));
  return parts.join('');
}

function _chBodyHTML(row) {
  const [, , kind, content, media] = row.m;
  switch (kind) {
    case 'TEXT':
    case 'NONPARTICIPANTBOTRESPONSE':
    case 'NOTE':
    case 'MEDIA':
      return media ? _chMediaHTML(row) : _chText(content);
    case 'SNAP_IMAGE': case 'SNAP_VIDEO': {
      const vid = kind === 'SNAP_VIDEO';
      // the picture alone; a label only when its file isn't in the export
      return (media && _chMediaHTML(row).replace(/<span class="ch-ghost">[^<]*<\/span>/g, ''))
        || `<span class="ch-pill ${vid ? 'snapv' : 'snapi'}">${vid ? tr('🎥 Snap vidéo') : tr('📸 Snap')}</span>`;
    }
    case 'STICKER': return tr('<span class="ch-pill">Sticker</span>');
    case 'SHARE': return media ? _chMediaHTML(row) : content ? _chText(content) : tr('<span class="ch-pill">↗ Partage</span>');
    case 'SHARESAVEDSTORY': return tr('<span class="ch-pill">↗ Story partagée</span>');
    case 'LOCATION': return tr('<span class="ch-pill">📍 Position partagée</span>');
    default: return `<span class="ch-pill">${esc(kind.toLowerCase())}</span>`;
  }
}

function _chRowHTML(row) {
  const [ts, s, kind] = row.m;
  const p = CH.conv.people[s] || { name: '?' };
  let h = row.dayBreak ? `<div class="ch-day" data-day="${_chIso(ts)}">${esc(_chDay(ts))}</div>` : '';
  if (kind.startsWith('STATUS')) {
    const what = CH_EVENTS[kind];
    const txt = what ? (kind.startsWith('STATUSCALL') ? what[0].toUpperCase() + what.slice(1) : `${p.name} ${what}`) : kind.toLowerCase();
    return h + `<div class="ch-event" title="${_chTime(ts)}">${esc(txt)}</div>`;
  }
  const color = _chColor(s);
  if (row.header) {
    const bot = kind === 'NONPARTICIPANTBOTRESPONSE';
    const name = esc((bot ? 'My AI' : p.name).toUpperCase());
    const who = CH.conv.group && !bot && !DEMO && p.u && s !== CH.conv.me   // a group member: tap to rename
      ? tr`<button class="ch-whon" data-rename="${esc(p.u)}" title="Renommer">${name}</button>` : name;
    h += `<div class="ch-who" style="color:${color}">${who}<span>${_chTime(ts)}</span></div>`;
  }
  return h + `<div class="ch-msg" style="--c:${color}" title="${esc(_chDateShort(ts) + ' ' + _chTime(ts))}">${_chBodyHTML(row)}</div>`;
}

function renderMessages() {
  if (CH.obs) { CH.obs.disconnect(); CH.obs = null; }
  const body = document.getElementById('ch-body');
  if (!body) return;
  CH.prep = _chPrepare();
  const rows = CH.prep;
  const c = CH.conv;
  const range = c.mediaRange && c.mediaRange.first
    ? tr`Médias et vocaux disponibles du ${_chDateShort(c.mediaRange.first + 'T12:00:00')} au ${_chDateShort(c.mediaRange.last + 'T12:00:00')} (période de ton export).` : '';
  const nBlocks = Math.ceil(rows.length / CH_BLOCK);
  const est = i => {   // reserved height before a block is drawn (fixed up once measured)
    let h = 0;
    for (const r of rows.slice(i * CH_BLOCK, (i + 1) * CH_BLOCK)) h += 26 + (r.header ? 22 : 0) + (r.dayBreak ? 38 : 0) + (r.mi.length ? 190 : 0);
    return h;
  };
  body.innerHTML = `
    <div class="ch-note">${CH.find ? tn(rows.length, '{n} message contenant « {q} »', '{n} messages contenant « {q} »', { q: esc(CH.find) }) : tn(rows.length, '{n} élément', '{n} éléments')}${CH.kind !== 'all' ? tr` · filtre : ${lc(CH_KINDS.find(k => k[0] === CH.kind)[1])}` : ''}
      ${range ? `<br>${range}` : ''}</div>
    <div class="ch-msgs">${Array.from({ length: nBlocks }, (_, i) =>
      `<div class="ch-block" data-b="${i}" style="min-height:${est(i)}px"></div>`).join('')}</div>
    ${c.mediaRange && c.mediaRange.last && rows.length && _chIso(rows[rows.length - 1].m[0]) > c.mediaRange.last
      ? tr`<div class="ch-endnote">Ton export de médias s’arrête au ${_chDateShort(c.mediaRange.last + 'T12:00:00')} :
         les photos, vidéos et vocaux plus récents n’y sont pas. Remonte la conversation pour les voir.</div>` : ''}`;

  _chWall();
  const blocks = [...body.querySelectorAll('.ch-block')];
  const fill = blk => {
    if (blk.dataset.filled || !blk.offsetParent) return;   // already drawn, or view hidden
    const i = +blk.dataset.b;
    const above = blk.getBoundingClientRect().bottom <= $scroll.getBoundingClientRect().top;
    const before = blk.offsetHeight;
    blk.innerHTML = rows.slice(i * CH_BLOCK, (i + 1) * CH_BLOCK).map(_chRowHTML).join('');
    blk.dataset.filled = '1';
    blk.style.minHeight = '';
    // Keep the view still when a block above it changes height (no scroll anchoring in WebKit).
    if (above) $scroll.scrollTop += blk.offsetHeight - before;
  };
  const empty = blk => {
    if (!blk.dataset.filled || !blk.offsetParent) return;          // hidden view: keep as is
    if (blk.querySelector('.vn.playing')) return;   // keep a playing voice note on screen
    blk.style.minHeight = blk.offsetHeight + 'px';
    blk.innerHTML = '';
    delete blk.dataset.filled;
  };
  CH.blocks = blocks; CH.fill = fill;
  // A chat opens on its latest messages, like Snapchat.
  blocks.slice(-2).forEach(fill);
  $scroll.scrollTop = $scroll.scrollHeight;
  CH.obs = new IntersectionObserver(entries => {
    for (const e of entries) (e.isIntersecting ? fill : empty)(e.target);
  }, { root: $scroll, rootMargin: '1500px 0px', threshold: 0 });
  blocks.forEach(b => CH.obs.observe(b));
  CH.jumped = false;
  requestAnimationFrame(() => { if (!CH.jumped) $scroll.scrollTop = $scroll.scrollHeight; });   // unless sent to a message meanwhile
}

// ── picture and wallpaper of a conversation (Chats/icons.json, Chats/wall-….txt) ──
// The header's avatar opens the menu; the picture is reduced here, then kept in the library.
function _chLookHTML() {
  const c = CH.conv;
  if (DEMO) return _chAvatar(c);
  return tr`<button class="ch-avbtn" data-pop="look" aria-label="Photo et fond d’écran" aria-expanded="false">${_chAvatar(c)}<i>${CH_CAMERA}</i></button>
    <div class="ch-menu" hidden>
      <button class="ch-opt" data-look="icon">${c.icon ? tr('Changer la photo') : tr('Ajouter une photo')}</button>
      ${c.icon ? tr`<button class="ch-opt" data-unlook="icon">Retirer la photo</button>` : ''}
      <button class="ch-opt" data-look="bg">${c.bg ? tr('Changer le fond d’écran') : tr('Ajouter un fond d’écran')}</button>
      ${c.bg ? tr`<button class="ch-opt" data-unlook="bg">Retirer le fond d’écran</button>` : ''}
    </div>`;
}

// The wallpaper is the scroller's own background (chats.css): it stays still behind the messages.
function _chWall() {
  const bg = CH.conv.bg;
  if (bg) $scroll.style.setProperty('--ch-wall', `url("${bg}")`); else $scroll.style.removeProperty('--ch-wall');
  document.getElementById('ch-body').classList.toggle('wall', !!bg && CH.view === 'messages');
}

function _chPickLook(what) {
  const input = CH.picker = document.createElement('input');   // kept: a detached input could be collected while the picker is open
  input.type = 'file';
  input.accept = 'image/*';
  input.addEventListener('change', async () => {
    const id = CH.conv?.id, file = input.files[0];
    if (!file || !id) return;
    let pic;
    try { pic = await _chShrink(file, what === 'icon'); } catch (e) { alert(tr('Cette image ne peut pas être lue. Choisis-en une autre.')); return; }
    if (CH.conv?.id === id) _chSetLook(what, pic);
  });
  input.click();
}

// Icon: a 256 px square (centred, a little high: faces). Wallpaper: the whole picture, 1600 px at most.
async function _chShrink(file, square) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h);
    const k = square ? 256 / side : Math.min(1, 1600 / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = square ? 256 : Math.round(w * k);
    cv.height = square ? 256 : Math.round(h * k);
    const g = cv.getContext('2d');
    g.fillStyle = '#222';   // under a transparent PNG
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, square ? -(w - side) / 2 * k : 0, square ? -(h - side) / 3 * k : 0, w * k, h * k);
    return cv.toDataURL('image/jpeg', .8);
  } finally { URL.revokeObjectURL(url); }
}

async function _chSetLook(what, pic) {
  const c = CH.conv;
  try {
    const r = await fetch('/api/chats/look', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, [what]: pic }) });
    if (!r.ok || !(await r.json()).ok) throw 0;
  } catch (e) { alert(tr('L’image n’a pas pu être enregistrée.')); return; }
  c[what] = pic;
  const row = what === 'icon' && CH.list?.conversations.find(x => x.id === c.id);
  if (row) row.icon = pic;
  if (CH.conv !== c) return;   // closed meanwhile
  $chatsView.querySelector('.ch-look').innerHTML = _chLookHTML();
  _chWall();
}

// ── names given in the app (Chats/names.json) ────────────────────────────────
// The pencil of a one-to-one, or a sender's name in a group, becomes a field: Enter saves,
// Escape (or leaving it unchanged) cancels, an empty name gives back the export's.
function _chRename(btn) {
  const u = btn.dataset.rename;
  const head = btn.closest('.ch-htitle');
  const shown = head ? head.querySelector('.ch-hname') : btn;
  const cur = (CH.conv.people.find(p => p.u === u) || {}).name || CH.conv.title;
  const input = document.createElement('input');
  input.className = 'ch-rename-in';
  input.value = cur;
  input.maxLength = 60;
  input.setAttribute('aria-label', tr('Renommer'));
  shown.replaceWith(input);
  if (head) btn.hidden = true;
  input.focus({ preventScroll: true });
  input.select();
  let done = false;
  const finish = async save => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    const back = () => { if (input.isConnected) input.replaceWith(shown); btn.hidden = false; };
    if (!save || name === cur) { back(); return; }
    input.disabled = true;
    try {
      const r = await fetch('/api/chats/rename', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u, name }) });
      if (!r.ok || !(await r.json()).ok) throw await httpError(r);
    } catch (e) { back(); return; }
    back();
    await _chRenamed();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

// After a rename: the open conversation shows the new names at once; the list and the
// Chat Media grid (who sent what) are fetched again when next shown.
async function _chRenamed() {
  CH.list = null;
  delete _mediaCache.chat;
  if (listSource === 'chat') listSource = null;
  const id = CH.conv.id;
  let fresh;
  try {
    fresh = await _chGet('/api/chats/conversation?id=' + encodeURIComponent(id), 'chats/conv_' + encodeURIComponent(id) + '.json');
  } catch (e) { return; }
  if (!CH.conv || CH.conv.id !== id) return;   // closed meanwhile
  CH.conv = fresh;                             // same messages, new names
  const title = $chatsView.querySelector('.ch-hname');
  if (title) title.textContent = fresh.title;
  if (CH.view === 'stats') { renderConvStats(); return; }
  voiceStop();
  for (const blk of CH.blocks || []) {        // redraw the blocks on screen (same heights)
    if (!blk.dataset.filled) continue;
    const i = +blk.dataset.b;
    blk.innerHTML = CH.prep.slice(i * CH_BLOCK, (i + 1) * CH_BLOCK).map(_chRowHTML).join('');
  }
}

// "Amis depuis le 12 mars 2017 (9 ans), ajouté par QR code" ('' when the export says nothing)
function _chFriendLine(f) {
  if (!f) return '';
  const how = CH_FRIEND_HOW[String(f.source || '').toLowerCase().replace(/^added (by|from) /, '').trim()];
  const day = f.since ? new Date(f.since).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, LANG === 'fr' ? '1er ' : '1 ') : '';
  if (!day) return how ? tr`Ajouté ${how}` : '';
  return tr`Amis depuis le ${day} (${fmtAge(f.since)})${how ? tr`, ajouté ${how}` : ''}`;
}

// ── statistics sheet ─────────────────────────────────────────────────────────
async function renderConvStats() {
  if (CH.obs) { CH.obs.disconnect(); CH.obs = null; }
  const body = document.getElementById('ch-body');
  body.classList.remove('wall');
  body.innerHTML = tr`<div class="state-view"><div class="spinner"></div><span>Calcul des statistiques…</span></div>`;
  $scroll.scrollTop = 0;
  let s;
  try {
    s = await _chGet('/api/chats/stats?id=' + encodeURIComponent(CH.conv.id),
                     'chats/stats_' + encodeURIComponent(CH.conv.id) + '.json');
  } catch (e) {
    showError(body, e, renderConvStats, tr('Impossible de calculer les statistiques'));
    return;
  }
  if (CH.view !== 'stats') return;
  body.innerHTML = _chStatsHTML(s);
}

function _chMonthsHTML(perMonth) {
  const months = Object.keys(perMonth);
  const mmax = Math.max(1, ...Object.values(perMonth));
  return `<div class="ch-months">${months.map(m => `<div class="col" title="${m} · ${_chNum(perMonth[m])}">
      <div class="bar" style="height:${Math.max(2, Math.round(perMonth[m] / mmax * 100))}px"></div></div>`).join('')}</div>
    <div class="ch-years">${months.map((m, i) => `<span style="left:${(i / Math.max(1, months.length - 1) * 100).toFixed(2)}%">${m.endsWith('-01') || i === 0 ? m.slice(0, 4) : ''}</span>`).join('')}</div>`;
}
const CH_DAYS = LANG === 'fr' ? ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']
  : Array.from({ length: 7 }, (_, i) => new Date(2024, 0, i + 1).toLocaleDateString(LOCALE, { weekday: 'short' }));   // 1 January 2024: a Monday
function _chHeatHTML(heatmap) {
  const hmax = Math.max(1, ...heatmap.flat());
  return `<div class="ch-hm">${heatmap.map((row, d) => `<div class="ch-hm-row"><span>${CH_DAYS[d]}</span>${row.map((n, h) =>
    `<i style="background:${CAL_STEPS[n ? Math.min(5, 1 + Math.floor(n / hmax * 4.999)) : 0]}" title="${CH_DAYS[d]} ${h} h · ${_chNum(n)}"></i>`).join('')}</div>`).join('')}
    <div class="ch-hm-row ch-hm-x"><span></span>${Array.from({ length: 24 }, (_, h) => `<b>${h % 6 === 0 ? h : ''}</b>`).join('')}</div></div>`;
}
const _chEmojisHTML = top => `<div class="ch-words emo">${top.map(([w, n]) => `<span title="${tr`${_chNum(n)} fois`}">${w} <small>${_chNum(n)}</small></span>`).join('')}</div>`;

// ── every conversation together (Conversations | Stats) ──────────────────────
async function renderGlobalStats() {
  const box = document.getElementById('ch-gstats');
  if (!CH.gstats) {
    const list = CH.list;
    box.innerHTML = '<div class="state-view"><div class="spinner"></div></div>';
    let s;
    try { s = await _chGet('/api/chats/stats', 'chats/stats_all.json'); }
    catch (e) { showError(box, e, renderGlobalStats, tr('Impossible de calculer les statistiques')); return; }
    if (CH.list !== list) return;       // the library changed meanwhile: asked again
    CH.gstats = s;
    if (!box.isConnected) return;       // a conversation was opened meanwhile
  }
  box.innerHTML = _chGlobalHTML(CH.gstats, CH.list);
}

function _chGlobalHTML(s, list) {
  const T = list.totals, total = s.sent + s.received, pct = Math.round(s.sent / Math.max(1, total) * 100);
  const kind = k => (s.kinds[k] || [0, 0])[0] + (s.kinds[k] || [0, 0])[1];
  const count = c => c.messages + c.snaps;
  const tile = (n, l) => `<div class="rt-tile"><div class="n">${n}</div><div class="l">${l}</div></div>`;
  const top = (group, n) => {      // the busiest conversations; a tap opens one
    const cs = list.conversations.filter(c => c.group === group && count(c)).sort((a, b) => count(b) - count(a)).slice(0, n);
    return cs.map((c, i) => `<button class="ch-top" data-id="${esc(c.id)}">
      <span class="rk">${i + 1}</span><span class="nm">${esc(c.title)}</span><span class="v">${_chNum(count(c))}</span>
      <span class="track"><i style="width:${(count(c) / count(cs[0]) * 100).toFixed(1)}%"></i></span></button>`).join('');
  };
  const friends = top(false, 5), groups = top(true, 3);
  const cats = CH_CATS.map(([k, l, c]) => [k === 'stickers' ? tr('Stickers') : l, c, k === 'stickers' ? kind('stickers') + kind('shares') : kind(k)]).filter(x => x[2]);
  const cmax = Math.max(1, ...cats.map(x => x[2]));
  const snaps = kind('snapsImage') + kind('snapsVideo');
  let records = '';
  if (!s.locked && total) {
    const hours = Array.from({ length: 24 }, (_, h) => s.heatmap.reduce((a, d) => a + d[h], 0));
    const h = hours.indexOf(Math.max(...hours)), night = hours.slice(0, 5).reduce((a, b) => a + b, 0);
    records = [
      s.busiestDay && ['📅', tr('Jour record'), _chDateShort(s.busiestDay.date + 'T12:00:00'), tr`${_chNum(s.busiestDay.n)} messages`],
      s.streak.days > 1 && ['🔥', tr('Plus longue série'), tr`${_chNum(s.streak.days)} jours`, tr`en ${new Date(s.streak.to + 'T12:00:00').getFullYear()}`],
      ['⏰', tr('Heure favorite'), `${h} h`, tr`${Math.round(hours[h] / total * 100)} % des messages`],
      night && ['🌙', tr('La nuit'), `${Math.round(night / total * 100)} %`, tr('entre 0 h et 5 h')],
      s.longestCall && ['📞', tr('Plus long appel'), _chDur(s.longestCall), ''],
      s.events.screenshots && ['📸', tr('Captures d’écran'), _chNum(s.events.screenshots), ''],
    ].filter(Boolean).map(([i, t, n, d]) =>
      `<div class="ch-award"><span class="ic">${i}</span><span><small>${t}</small><b>${n}</b>${d ? `<em>${d}</em>` : ''}</span></div>`).join('');
  }
  return tr`<div class="ch-stats">
    <div class="rt-hero"><div class="big">${_chNum(total)}</div>
      <div class="sub">messages et snaps${T.first ? tr` depuis ${new Date(T.first).getFullYear()}` : ''}</div></div>
    <div class="ch-duel">
      <div class="bar"><i class="me" style="flex:${s.sent}"></i><i style="flex:${s.received}"></i></div>
      <div class="lg"><span><b>${pct} %</b> envoyés</span><span><b>${100 - pct} %</b> reçus</span></div>
    </div>
    <div class="rt-tiles">
      ${tile(_chNum(T.conversations), tr('Conversations'))}${tile(_chNum(s.activeDays), tr('Jours actifs'))}${tile(_chNum(snaps), tr('Snaps'))}
      ${tile(_chNum(kind('notes')), tr('Vocaux'))}${tile(_chNum(T.calls), tr('Appels'))}${tile(_chDur(T.callSeconds), tr('En appel'))}
    </div>
    ${friends ? tr`<div class="rt-sec">Top amis</div>${friends}` : ''}
    ${groups ? tr`<div class="rt-sec">Top groupes</div>${groups}` : ''}
    <div class="rt-sec">Types de messages</div>
    ${cats.map(([l, c, n]) => `<div class="ch-bar-row"><span class="ch-bar-name">${l}</span>
      <span class="ch-bar-track"><span class="ch-bar" style="width:${(n / cmax * 100).toFixed(1)}%"><i style="flex:1;background:${c}"></i></span></span>
      <span class="ch-bar-v">${_chNum(n)}</span></div>`).join('')}
    ${snaps ? tr('<p class="ch-foot">Snapchat n’exporte qu’une partie des anciens snaps.</p>') : ''}
    ${s.locked ? lockHTML(tr('Activité par mois, jours et heures, emojis et records.')) : tr`
    <div class="rt-sec">Au fil des mois</div>${_chMonthsHTML(s.perMonth)}
    <div class="rt-sec">Jours et heures</div>${_chHeatHTML(s.heatmap)}
    ${s.topEmojis.length ? tr`<div class="rt-sec">Emojis</div>${_chEmojisHTML(s.topEmojis)}` : ''}
    <div class="rt-sec">Records</div><div class="ch-awards">${records}</div>`}
  </div>`;
}

function _chStatsHTML(s) {
  const T = s.totals;
  const tot = T.total || 0;
  const snaps = (T.snapsImage || 0) + (T.snapsVideo || 0);
  const people = s.people;
  const top = people.slice(0, 12);
  const rest = people.slice(12);
  if (rest.length) {   // more than 12 people: fold the rest into "Autres"
    const o = { name: tr`Autres (${rest.length})`, total: 0 };
    for (const p of rest) { o.total += p.total; for (const [k] of CH_CATS) o[k] = (o[k] || 0) + (k === 'stickers' ? p.stickers + p.shares : p[k]); }
    top.push(o);
  }
  const catVal = (p, k) => k === 'stickers' ? (p.stickers || 0) + (p.shares || 0) : (p[k] || 0);
  const pmax = Math.max(1, ...top.map(p => p.total));
  const legend = `<div class="ch-legend">${CH_CATS.map(([, l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}</div>`;
  const bars = top.map(p => `
    <div class="ch-bar-row">
      <span class="ch-bar-name">${esc(p.name)}</span>
      <span class="ch-bar-track"><span class="ch-bar" style="width:${(p.total / pmax * 100).toFixed(1)}%">${
        CH_CATS.map(([k, l, c]) => { const v = catVal(p, k); return v ? `<i style="flex:${v};background:${c}" title="${esc(p.name)} · ${l}${COLON}${_chNum(v)}"></i>` : ''; }).join('')
      }</span></span>
      <span class="ch-bar-v">${_chNum(p.total)}</span>
    </div>`).join('');

  const cell = v => v == null ? '–' : _chNum(v);
  const table = tr`<table class="ch-table"><thead><tr><th></th><th>Messages</th><th>Snaps 📸</th><th>Snaps 🎥</th>
      <th>Vocaux</th><th>Médias</th><th>Relances</th><th>Réponse</th><th>La nuit</th><th>Captures</th></tr></thead><tbody>${
    people.map(p => `<tr><th>${esc(p.name)}</th><td>${cell(p.text + p.stickers + p.shares + p.notes + p.media)}</td>
      <td>${cell(p.snapsImage)}</td><td>${cell(p.snapsVideo)}</td>
      <td>${cell(p.notes)}${p.voiceSeconds ? `<small>${_chDur(p.voiceSeconds)}</small>` : ''}</td><td>${cell(p.media)}</td>
      <td>${cell(p.starts)}</td><td>${p.replyMedian == null ? '–' : _chDur(p.replyMedian)}</td>
      <td>${cell(p.night)}</td><td>${cell(p.screenshots)}</td></tr>`).join('')}</tbody></table>`;

  const leader = people[0];
  const nightOwl = people.filter(p => p.night).sort((a, b) => b.night / b.total - a.night / a.total)[0];
  const starter = people.slice().sort((a, b) => b.starts - a.starts)[0];
  const fastest = people.filter(p => p.replyMedian != null && p.total >= 20).sort((a, b) => a.replyMedian - b.replyMedian)[0];
  const snapper = people.slice().sort((a, b) => (b.snapsImage + b.snapsVideo) - (a.snapsImage + a.snapsVideo))[0];
  const awards = [
    leader && ['🏆', tr('Le plus bavard'), leader.name, tr`${_chNum(leader.total)} messages et snaps`],
    snapper && (snapper.snapsImage + snapper.snapsVideo) && ['📸', tr('Roi des snaps'), snapper.name, `${_chNum(snapper.snapsImage + snapper.snapsVideo)} snaps`],
    starter && starter.starts && ['💬', tr('Celui qui relance'), starter.name, tr`${_chNum(starter.starts)} fois après un silence de 6 h`],
    fastest && ['⚡', tr('Le plus rapide'), fastest.name, tr`répond en ${_chDur(fastest.replyMedian)} (médiane)`],
    nightOwl && ['🌙', tr('Le noctambule'), nightOwl.name, tr`${_chNum(nightOwl.night)} messages entre 0 h et 5 h`],
  ].filter(Boolean);

  const ev = s.events || {};
  const friend = s.group ? '' : _chFriendLine(s.friend);
  return tr`
    <div class="ch-stats">
      <div class="rt-hero">
        <div class="big">${_chNum(tot)}</div>
        <div class="sub">messages et snaps · depuis le ${s.first ? _chDateShort(s.first) : '–'}</div>
        ${friend ? `<div class="sub ch-friend">${esc(friend)}</div>` : ''}
      </div>
      <div class="rt-tiles">
        <div class="rt-tile"><div class="n">${_chNum(s.activeDays)}</div><div class="l">Jours actifs</div></div>
        <div class="rt-tile"><div class="n">${tr`${_chNum(s.streak.days)} j`}</div><div class="l">Plus longue série</div></div>
        <div class="rt-tile"><div class="n">${_chNum(snaps)}</div><div class="l">Snaps échangés</div></div>
        <div class="rt-tile"><div class="n">${_chNum(T.notes)}</div><div class="l">Vocaux${s.voiceSeconds ? tr` · ${_chDur(s.voiceSeconds)} à écouter` : ''}</div></div>
      </div>
      ${awards.length ? `<div class="ch-awards">${awards.map(([i, t, n, d]) =>
        `<div class="ch-award"><span class="ic">${i}</span><span><small>${t}</small><b>${esc(n)}</b><em>${esc(d)}</em></span></div>`).join('')}</div>` : ''}
      <div class="rt-sec">Qui parle le plus</div>
      ${legend}<div class="ch-bars">${bars}</div>
      ${snaps ? tr`<p class="ch-foot">Snapchat ne conserve qu’une partie de l’historique des snaps, surtout pour les années anciennes : les nombres de snaps sont inférieurs à la réalité.</p>` : ''}
      ${s.locked ? lockHTML(tr('Activité par mois, jours et heures, détail par personne, mots et emojis les plus utilisés, records.')) : tr`
      <div class="rt-sec">Activité par mois</div>
      ${_chMonthsHTML(s.perMonth)}
      <div class="rt-sec">Jours et heures</div>
      ${_chHeatHTML(s.heatmap)}
      <div class="rt-sec">Détail par personne</div>
      <div class="ch-table-wrap">${table}</div>
      <p class="ch-foot">Relances : premier message après 6 h de silence. Réponse : temps médian avant de répondre à quelqu’un d’autre.</p>
      ${s.topWords.length ? tr`<div class="rt-sec">Mots les plus utilisés</div>
        <div class="ch-words">${s.topWords.map(([w, n]) => `<span title="${tr`${_chNum(n)} fois`}">${esc(w)} <small>${_chNum(n)}</small></span>`).join('')}</div>` : ''}
      ${s.topEmojis.length ? tr`<div class="rt-sec">Emojis</div>
        ${_chEmojisHTML(s.topEmojis)}` : ''}
      <div class="rt-sec">Records</div>
      <div class="sub" style="color:#bbb;font-size:13px;line-height:1.7">
        ${s.busiestDay ? tr`Jour le plus actif : <b>${_chDateShort(s.busiestDay.date + 'T12:00:00')}</b> (${tr`${_chNum(s.busiestDay.n)} messages`})<br>` : ''}
        ${s.streak.days > 1 ? tr`Plus longue série : <b>${_chNum(s.streak.days)} jours</b> d’affilée, du ${_chDateShort(s.streak.from + 'T12:00:00')} au ${_chDateShort(s.streak.to + 'T12:00:00')}<br>` : ''}
        ${ev.screenshots ? tr`Captures d’écran : <b>${_chNum(ev.screenshots)}</b><br>` : ''}
        ${ev.erased ? tr`Messages effacés : <b>${_chNum(ev.erased)}</b><br>` : ''}
        ${T.saved != null ? tr`Messages enregistrés dans la conversation : <b>${_chNum(T.saved)}</b>` : ''}
      </div>
      <p class="ch-foot">Le texte des messages non enregistrés n’est pas dans l’export Snapchat : ils sont comptés, mais pas dans les mots.</p>`}
    </div>`;
}

// From the lightbox (Chat Media tab): open the conversation of a media, on that very message.
async function openInConversation(convId, ts, path) {
  closeLb(true);
  document.querySelector('.tab[data-view="chats"]')?.click();
  await openConversation(convId);
  if (!CH.prep) return;   // could not be opened
  CH.jumped = true;
  const i = CH.prep.findIndex(r => r.m[4] && r.m[4].some(x => x && x[0] === path));
  if (i < 0) jumpToDay(_chIso(ts)); else jumpToMessage(i);
}

// Put a message in the middle of the screen and light it up. The blocks around it are drawn first; it is placed
// again while others get their real height, unless a finger takes over.
function jumpToMessage(i) {
  const b = Math.floor(i / CH_BLOCK), blk = CH.blocks[b];
  for (const x of [blk, CH.blocks[b - 1], CH.blocks[b + 1]]) if (x) CH.fill(x);
  const at = () => blk.querySelectorAll('.ch-msg,.ch-event')[i % CH_BLOCK];   // one per row
  let stop = false;
  const place = () => {
    const el = at();
    el?.classList.add('ch-hit');   // each time: the opening may have redrawn the block
    if (stop || !el) return;
    const r = el.getBoundingClientRect(), s = $scroll.getBoundingClientRect();
    $scroll.scrollTop += r.top + Math.min(r.height, s.height) / 2 - s.top - s.height / 2;
  };
  for (const ev of ['pointerdown', 'wheel']) $scroll.addEventListener(ev, () => { stop = true; }, { once: true, passive: true });
  place();
  for (const ms of [50, 150, 400]) setTimeout(place, ms);
}

// Scroll the open conversation to the first message of a day (or the next day with messages).
function jumpToDay(iso) {
  const rows = CH.prep;
  if (!rows || !rows.length) return;
  let i = rows.findIndex(r => _chIso(r.m[0]) >= iso);
  if (i < 0) i = rows.length - 1;
  const blk = CH.blocks[Math.floor(i / CH_BLOCK)];
  CH.fill(blk);
  const day = _chIso(rows[i].m[0]);
  const el = blk.querySelector(`.ch-day[data-day="${day}"]`) || blk;
  const head = $chatsView.querySelector('.ch-head');
  $scroll.scrollTop += el.getBoundingClientRect().top - $scroll.getBoundingClientRect().top - (head ? head.offsetHeight : 0) - 8;
}
