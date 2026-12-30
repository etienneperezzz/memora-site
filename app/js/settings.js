// Réglages panel: library location, license, app files, version. The phone apps show a native screen
// instead (mobile/app/src/settings.ts); this one is the desktop's and the phone UI's in a browser.
// Classic script sharing the page's global scope (see index.html for the load order).
'use strict';

// ── Réglages: where the data lives, license, version (desktop/local only) ─────
(function settingsUI(){
  if (DEMO) return;
  const btn = document.getElementById('settings-btn');
  btn.style.display = '';
  const appApi = () => window.pywebview && window.pywebview.api && window.pywebview.api.open_path
    ? window.pywebview.api : null;
  const gb = n => (n / 1e9).toLocaleString(LOCALE, { maximumFractionDigits: 1 }) + tr` Go`;
  const mb = n => n >= 1e9 ? gb(n) : Math.round(n / 1e6).toLocaleString(LOCALE) + tr` Mo`;


  const modal = document.createElement('div');
  modal.id = 'set-modal';
  modal.innerHTML = tr`<div class="box" role="dialog" aria-modal="true" aria-labelledby="set-title">
    <button class="x" id="set-close" aria-label="Fermer">×</button>
    <h2 id="set-title">Réglages</h2>
    <div id="set-body">Chargement…</div>
  </div>`;
  document.body.appendChild(modal);
  const body = modal.querySelector('#set-body');
  const close = () => modal.classList.remove('on');
  modal.querySelector('#set-close').onclick = close;
  modal.onclick = e => { if (e.target === modal) close(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.classList.contains('on')) close(); });

  const openBtn = p => p && appApi()
    ? tr`<button class="s" data-open="${esc(p)}">Ouvrir</button>` : '';
  const row = (k, v, action = '') => `<div class="row"><div class="k">${k}</div><div class="v">${v}</div>${action}</div>`;

  function render(d){
    // the phone (bridge.ts): reopens « Où ranger tes souvenirs ? »; on a server, « Sur ce téléphone » does it
    const phoneMove = !!(phone() && phone().pickLibrary && !phone().server());
    const canMove = !!(appApi() && appApi().pick_existing_library) || phoneMove;
    const L = d.license || window.memoraLic || {}, c = L.counts || {}, w = L.waiting || {}, ch = L.chats || {};
    const tot = (c.memories || 0) + (c.chat || 0) + (w.memories || 0) + (w.chat || 0) + (ch.all || 0);
    const keyRows = () => row(tr('Email'), esc(L.email || ''))
          + (L.order ? row(tr('Commande'), esc(String(L.order))) : '')
          + (since ? row(tr('Activée le'), esc(since)) : '')
          + row(tr('Clé'), '', tr('<button class="s danger" id="set-deact">Désactiver</button>'));
    // the phone (store.ts): a purchase in the App Store / Google Play, with its key for the computer
    const storeRows = () => row(tr('Achat'), esc(window.MEMORA_STORE_NAME || 'App Store'),
                tr('<button class="s" id="set-deskkey">Clé pour l’ordinateur</button>'));
    const licRows = () => (L.store && L.store !== 'free' ? storeRows() : '')
          + (L.keyPlan === undefined || L.keyPlan !== 'free' ? keyRows() : '');
    const since = L.iat ? new Date(L.iat * 1000).toLocaleDateString(LOCALE, { day:'numeric', month:'long', year:'numeric' }) : '';
    let lic;
    const upTo = n => tr`${n.toLocaleString(LOCALE)} plus récents par catégorie`;
    if (!L.plan) {
      lic = row(tr('Statut'), WAIT);
    } else if (L.devBypass) {
      lic = row(tr('Statut'), `<span class="pro">${L.plan === 'pro' ? tr('Illimitée') : L.plan === 'starter' ? tr('Essentiel') : tr('Gratuite')}</span>`
          + tr('<small>Mode développeur</small>'));
    } else if (L.plan === 'pro') {
      lic = row(tr('Statut'), tr('<span class="pro">Illimitée, à vie</span>')) + licRows();
    } else if (L.plan === 'starter') {
      lic = row(tr('Statut'), tr`<span class="pro">Essentiel, à vie</span><small>${upTo(L.starterLimit)}</small>`,
                tr('<button class="s y" id="set-unlock">Passer à l’illimité</button>')) + licRows();
    } else {
      lic = row(tr('Statut'), tr`Version gratuite<small>${upTo(L.freeLimit)}</small>`,
                tr('<button class="s y" id="set-unlock">Débloquer</button>'));
    }
    body.innerHTML =
      tr('<h3>Bibliothèque</h3>')
      + row(tr('Emplacement'), `<span class="path">${d.version ? esc(d.library || tr('non configurée')) : WAIT}</span>`
            + (canMove ? '<small id="set-moveerr" class="err" hidden></small>' : ''),
            openBtn(d.library) + (canMove ? tr('<button class="s" id="set-move">Changer</button>') : ''))
      + (d.diskFree != null ? row(tr('Espace disque'), tr`${gb(d.diskFree)} libres sur ${gb(d.diskTotal)}`) : '')
      + row(tr('Contenu'), !L.counts ? WAIT : tr`${(c.memories || 0).toLocaleString(LOCALE)} souvenirs, ${(c.chat || 0).toLocaleString(LOCALE)} Chat Media`)
      + serverRow()
      + '<div id="set-phone"></div>'
      + tr('<h3>Licence</h3>') + lic
      + (d.configDir && !(phone() && phone().server()) ? tr('<h3>Fichiers de l’app</h3>')
      + row(tr('Réglages'), `<span class="path">${esc(d.configDir)}</span>`, openBtn(d.configDir))
      + row(tr('Miniatures'), tr`<span class="path">${esc(d.cacheDir)}</span><small>${mb(d.cacheBytes)} en cache, recréées si besoin.</small>`, openBtn(d.cacheDir)) : '')
      + tr('<h3>À propos</h3>')
      + row(tr('Version'), d.version ? esc(d.version) : WAIT)
      + row(tr('Aide'), '<a href="mailto:contact@memorizzz.com" style="color:#FFFC00">contact@memorizzz.com</a>'
            + tr('<small><a href="https://memorizzz.com/mentions-legales/" target="_blank" rel="noopener" style="color:inherit">Mentions légales</a></small>'))
      + tr('<p class="foot">Lieux : GeoNames (CC BY 4.0). Carte : © OpenStreetMap.<br>')
      + tr('Non affilié à Snap Inc. Snapchat est une marque de Snap Inc.</p>');

    body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => appApi().open_path(b.dataset.open));
    if (appApi() && appApi().phone_access) phoneAccess(body.querySelector('#set-phone'));
    wireServer();
    // the library was moved (other disk, other folder): point the app to it; the page reloads on it
    const move = body.querySelector('#set-move');
    if (move) move.onclick = async () => {
      const err = body.querySelector('#set-moveerr');
      if (appImporting) { err.hidden = false; err.textContent = tr('Attends la fin de l’import en cours.'); return; }
      if (phoneMove) return phone().pickLibrary();
      const r = await appApi().pick_existing_library();
      if (!r) return;
      if (!r.ok) { err.hidden = false; err.textContent = tr('Ce dossier ne contient pas de bibliothèque Memorizzz.'); return; }
      location.reload();
    };
    const unlock = body.querySelector('#set-unlock');
    if (unlock) unlock.onclick = () => { close(); document.getElementById('lic-unlock').click(); };
    const deskKey = body.querySelector('#set-deskkey');
    if (deskKey) deskKey.onclick = () => { close(); if (window.memorizzzDesktopKey) window.memorizzzDesktopKey(); };
    const deact = body.querySelector('#set-deact');
    if (deact) deact.onclick = async () => {
      if (!deact.dataset.armed) { deact.dataset.armed = '1'; deact.textContent = tr('Confirmer'); return; }
      await fetch('/api/license/deactivate', { method: 'POST' });
      last = {}; window.memoraLic = null;
      for (const k in _mediaCache) delete _mediaCache[k];
      _geoLoaded = false; _statsLoaded = false; _tripsData = null;
      if (currentView === 'list') load();
      if (window.memoraLicenseRefresh) window.memoraLicenseRefresh();
      show();
    };
  }

  function wireServer(){
    const pick = body.querySelector('#set-srv-pick');
    if (pick) pick.onclick = () => phone().pickServer();
    const leave = body.querySelector('#set-srv-leave');
    if (leave) leave.onclick = () => {   // back to a library on this phone
      if (!leave.dataset.armed) { leave.dataset.armed = '1'; leave.textContent = tr('Confirmer'); return; }
      phone().leaveServer();
    };
  }

  // The phone (mobile/app/src/bridge.ts): the server it reads the library from, or how to connect to one.
  const phone = () => window.MEMORA_NATIVE && window.MEMORA_NATIVE.server ? window.MEMORA_NATIVE : null;
  function serverRow(){
    const N = phone();
    if (!N) return '';
    const srv = N.server();
    return srv
      ? row(tr('Serveur'), `${esc(srv.name || 'Serveur Memorizzz')}<small>${esc(srv.url)}</small>`,
            tr('<button class="s" id="set-srv-pick">Changer</button>'))
        + row(tr('Sur ce téléphone'), tr('Ranger tes souvenirs ici<small>Pour importer ton export et le garder sur ce téléphone.</small>'),
            tr('<button class="s" id="set-srv-leave">Choisir</button>'))
      : row(tr('Serveur'), tr('Aucun<small>Pour lire ta bibliothèque sur un Mac, un Raspberry Pi ou un NAS.</small>'),
            tr('<button class="s" id="set-srv-pick">Se connecter</button>'));
  }

  // « Accès depuis le téléphone » (desktop): the app serves this library to the phone over the home
  // network or a VPN, with a pairing code (desktop/src/network.ts). Off by default.
  const devicesHtml = list => !list || !list.length
    ? tr('Aucun pour l’instant<small>Apparaît quand ton téléphone se connecte.</small>')
    : tn(list.length, '{n} connecté', '{n} connectés')
      + list.map(d => `<span class="path">${esc(d.name)}</span><small>${esc(d.ip)}</small>`).join('');
  async function phoneAccess(box, p){
    try { p = p || await appApi().phone_access(); } catch(e) { return; }
    box.innerHTML = tr('<h3>Accès depuis le téléphone</h3>')
      + row(tr('Partage'), p.on
          ? tr('Activé<small>Ton téléphone lit cette bibliothèque chez toi ou par VPN (Tailscale…). L’ordinateur reste éveillé.</small>')
          : tr('Désactivé<small>Pour voir tes souvenirs sur ton téléphone sans les copier dessus.</small>'),
          `<button class="s${p.on ? '' : ' y'}" id="set-phone-on">${p.on ? tr('Désactiver') : tr('Activer')}</button>`)
      + (p.on
        ? row(tr('Adresse'), p.addresses.length
            ? p.addresses.map(a => `<span class="path">${esc(a.url)}</span><small>${esc(tm(a.label))}</small>`).join('')
            : tr('Aucun réseau pour l’instant'))
          + tr('<div class="row"><div class="k">Connectés</div><div class="v" id="set-devices">') + devicesHtml(p.devices) + '</div></div>'
          + row(tr('Mot de passe'), tr`<span class="path">${esc(p.code)}</span><small>À saisir une fois dans l’app, sur le téléphone.</small>`,
                tr('<button class="s" id="set-phone-pw">Choisir</button><button class="s" id="set-phone-code">Nouveau code</button>'))
          + '<div class="row" id="set-pw-row" hidden><div class="k"></div><div class="v">'
          + tr('<input id="set-pw" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ton mot de passe">')
          + tr('<small>10 caractères minimum, des lettres et au moins un chiffre. Ex. : chaton-velo-2024. ')
          + tr('Les téléphones déjà connectés devront le saisir.</small><small id="set-pw-err" class="err" hidden></small></div>')
          + tr('<button class="s y" id="set-pw-ok">Valider</button></div>')
        : '');
    box.querySelector('#set-phone-on').onclick = async () => phoneAccess(box, await appApi().set_phone_access(!p.on));
    // the connected devices, refreshed while Réglages stays open (the rest of the box is left alone: the password field)
    clearInterval(box._tick);
    if (p.on) box._tick = setInterval(async () => {
      const el = box.querySelector('#set-devices');
      if (!el) return clearInterval(box._tick);
      try { el.innerHTML = devicesHtml((await appApi().phone_access()).devices); } catch(e) { /* next tick */ }
    }, 3000);
    const code = box.querySelector('#set-phone-code');
    if (code) code.onclick = async () => {   // the phones already paired will have to enter the new one
      if (!code.dataset.armed) { code.dataset.armed = '1'; code.textContent = tr('Confirmer'); return; }
      phoneAccess(box, await appApi().new_phone_code());
    };
    // a password easier to remember than the code; the rules are checked by the server (network.ts weakCode)
    const pw = box.querySelector('#set-phone-pw');
    if (pw) pw.onclick = () => { box.querySelector('#set-pw-row').hidden = false; box.querySelector('#set-pw').focus(); };
    const ok = box.querySelector('#set-pw-ok');
    if (ok) ok.onclick = async () => {
      const err = box.querySelector('#set-pw-err');
      try { phoneAccess(box, await appApi().set_phone_code(box.querySelector('#set-pw').value)); }
      catch(e) { err.hidden = false; err.textContent = tm(String(e.message || e).replace(/^.*Error: /, '')); }
    };
  }

  // Shown at once with the last known figures (kept between launches), « … » for those never read; the fresh ones
  // (files, conversations, disk: seconds on a big library or during an import) replace them when they come.
  const WAIT = '…', KEPT = 'memora.settings';
  let last = {}, turn = 0;
  try { last = JSON.parse(localStorage.getItem(KEPT)) || {}; } catch(e) { /* none */ }
  async function show(){
    const mine = ++turn;
    modal.classList.add('on');
    render(last);
    try {
      const r = await fetch('/api/settings');   // not getJSON: a failure must not flip the app to demo mode
      if (!r.ok) throw await httpError(r);
      const d = await r.json(), same = JSON.stringify(d) === JSON.stringify(last);
      if (mine !== turn) return;                // opened again meanwhile: that one draws
      last = d;
      try { localStorage.setItem(KEPT, JSON.stringify(d)); } catch(e) { /* full */ }
      // nothing new, or a field / a « Confirmer » in use: leave the panel alone
      if (same || body.querySelector('[data-armed]') || body.contains(document.activeElement) && document.activeElement.type === 'text') return;
      render(d);
    }
    catch(e) {
      if (mine !== turn || last.version && !(phone() && phone().server())) return;   // what is shown stays
      // on the phone, a server that refuses (new code) or is gone must still leave a way out: change it or leave it
      body.innerHTML = phone() && phone().server()
        ? tr('<h3>Bibliothèque</h3>') + serverRow() + tr('<p class="foot">Serveur injoignable ou code changé.</p>')
        : '';
      if (!body.innerHTML) showError(body, e, show, tr('Impossible d’afficher les réglages'));
      wireServer();
    }
  }
  btn.addEventListener('click', show);
})();
