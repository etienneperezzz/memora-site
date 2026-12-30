// Souvenirs carousel: on this day, trips, seasons, random.
// Classic script sharing the page's global scope (see index.html for the load order).
'use strict';

// ── Souvenirs carousel ───────────────────────────────────────────────────────
// Cards built from the already-loaded day-groups (flashbacks / random / season)
// plus the /api/trips endpoint (voyages). Tapping a card opens its snaps in the
// existing lightbox — same pattern the map uses (flatItems = …; openLb(0)).
const $souv = document.getElementById('souvenirs');
let _souvCards = [];                 // [{items}] parallel to the rendered cards
let _tripsData = null;               // cached /api/trips result for the current source
const SEASONS = [['hiver',[12,1,2]], ['printemps',[3,4,5]], ['été',[6,7,8]], ['automne',[9,10,11]]];

async function buildSouvenirs() {
  // Souvenirs and Chat Media (no trips there: busiest month of each conversation instead).
  if (!['memories', 'chat'].includes(currentSource) || !allGroups.length) { $souv.hidden = true; return; }
  if (currentSource === 'memories' && _tripsData === null) {
    renderSouvenirs();            // the other cards at once: the trips read every file's place
    if (appImporting) return;     // the library is still changing: trips once it is complete
    if (window.MEMORA_NATIVE) await new Promise(r => setTimeout(r, 1500));   // after the first thumbnails
    try { _tripsData = await getJSON('/api/trips?source=memories', 'trips_memories.json'); }
    catch (e) { _tripsData = []; }
    if (currentSource !== 'memories' || currentView !== 'list') return;   // left Souvenirs while the trips were computed
  }
  renderSouvenirs();
}

function _souvThisDay() {
  // Snaps from the same calendar day in past years (±3 days if the exact day is empty).
  const now = new Date();
  const curY = now.getFullYear();
  const ord = d => { const x = new Date(now.getFullYear(), d.getMonth(), d.getDate()); return Math.round((x - new Date(now.getFullYear(), 0, 0)) / 864e5); };
  const today = ord(now);
  const best = {};   // year -> {dist, group}
  for (const g of allGroups) {
    const y = +g.date.slice(0, 4);
    if (y >= curY) continue;
    const gd = new Date(g.date + 'T12:00:00');
    let dist = Math.abs(ord(gd) - today);
    dist = Math.min(dist, 365 - dist);           // wrap around the year
    if (dist > 3) continue;
    if (!best[y] || dist < best[y].dist) best[y] = { dist, group: g };
  }
  // One "Flashback" story for the day: every past year's snaps, the most recent year first.
  const items = Object.keys(best).sort().reverse().flatMap(y => best[y].group.items);
  if (!items.length) return [];
  return [{ kind: t('Ce jour-là'), title: 'Flashback', sub: now.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' }),
            cover: _souvCover(items), items }];
}

// A card's picture: its first photo or video (a voice note has no thumbnail: the card is then purple).
const _souvCover = items => (items.find(it => it.type !== 'audio') || {}).path || '';

function _souvConvPeaks() {
  // Chat Media: each conversation's busiest month → "Les potes", "juillet 2023".
  const per = new Map();   // cid -> {title, months: {YYYY-MM: items}}
  for (const g of allGroups) for (const it of g.items) {
    if (!it.cid) continue;
    const c = per.get(it.cid) || per.set(it.cid, { title: it.conv || nameOf(it.by) || '', months: {} }).get(it.cid);
    (c.months[g.date.slice(0, 7)] ||= []).push(it);
  }
  const peaks = [];
  for (const c of per.values()) {
    const [ym, items] = Object.entries(c.months).sort((a, b) => b[1].length - a[1].length)[0];
    if (items.length >= 8) peaks.push({ c, ym, items });
  }
  return peaks.sort((a, b) => b.items.length - a.items.length).slice(0, 6).map(({ c, ym, items }) => ({
    kind: t('Intense'), title: c.title,
    sub: new Date(ym + '-15T12:00:00').toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }),
    cover: _souvCover(items), items,
  }));
}

function _souvSeasons() {
  // Busiest (year, season) buckets → "Ton été", "2023".
  const buckets = {};   // "year|season" -> {items, label, year}
  for (const g of allGroups) {
    const y = g.date.slice(0, 4), mo = +g.date.slice(5, 7);
    const s = SEASONS.find(([, ms]) => ms.includes(mo));
    if (!s) continue;
    const k = y + '|' + s[0];
    (buckets[k] || (buckets[k] = { items: [], label: s[0], year: y })).items.push(...g.items);
  }
  return Object.values(buckets)
    .filter(b => b.items.length >= 8)
    .sort((a, b) => b.items.length - a.items.length)
    .slice(0, 3)
    .map(b => ({ kind: tr('Rétro'), title: tf('Ton {s} {y}', { s: t(b.label), y: '' }).trim(), sub: b.year,   // the year on its own line: never cut off
                 cover: b.items[0].path, items: b.items }));
}

function _souvRandom() {
  const g = allGroups[Math.floor(Math.random() * allGroups.length)];
  if (!g) return null;
  const it = g.items[Math.floor(Math.random() * g.items.length)];
  return { kind: t('Au hasard'), title: t('Surprise'), sub: fmtFR(g.date),
           cover: it.type === 'audio' ? _souvCover(g.items) : it.path, items: g.items, reroll: true };
}

function renderSouvenirs() {
  const chat = currentSource === 'chat';
  const trips = chat ? [] : (_tripsData || []).slice(0, 6).map(trip => ({
    kind: t('Voyage'), title: trip.city,
    sub: new Date(trip.end + 'T12:00:00').toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }),
    cover: trip.cover, items: trip.items,
  }));
  const rnd = _souvRandom();
  let cards = chat ? [..._souvThisDay(), ..._souvConvPeaks()] : [..._souvThisDay(), ...trips, ..._souvSeasons()];
  cards = cards.slice(0, 9);
  if (rnd) cards.push(rnd);              // always end on a surprise

  // the picture on the card opens first, the others follow in their order
  for (const c of cards) {
    const at = c.items.findIndex(it => it.path === c.cover);
    if (at > 0) c.items = [c.items[at], ...c.items.slice(0, at), ...c.items.slice(at + 1)];
  }
  _souvCards = cards;
  if (!cards.length) { $souv.hidden = true; return; }
  $souv.hidden = false;
  $souv.innerHTML = cards.map((c, i) => `
    <div class="souv-card" data-i="${i}">
      ${c.cover ? `<img src="${thumbUrl(c.cover)}" loading="lazy" decoding="async" alt="">` : ''}
      <div class="souv-grad"></div>
      <div class="souv-kind">${esc(c.kind)}</div>
      ${c.reroll ? tr('<button class="souv-reroll" data-reroll aria-label="Un autre">↻</button>') : ''}
      <div class="souv-txt">
        <div class="souv-title">${esc(c.title)}</div>
        ${c.sub ? `<div class="souv-sub">${esc(c.sub)}</div>` : ''}
      </div>
    </div>`).join('');
}

$souv.addEventListener('click', e => {
  if (e.target.closest('[data-reroll]')) { renderSouvenirs(); return; }
  const card = e.target.closest('.souv-card');
  if (!card) return;
  const c = _souvCards[+card.dataset.i];
  if (c && c.items.length) { flatItems = c.items; openLb(0, false, { cards: _souvCards, i: +card.dataset.i }, () => $souv.children[lbStories.i]); }   // a story: swipe = next card
});
