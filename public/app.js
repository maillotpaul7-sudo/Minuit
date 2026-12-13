const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BADGES = {
  creator: ['👑', 'Créateur'], moderator: ['🔨', 'Modérateur'], verified: ['✅', 'Email vérifié'], early: ['🌱', 'Pionnier'],
  partner: ['🤝', 'Partenaire'], bughunter: ['🐛', 'Chasseur de bugs'], supporter: ['💎', 'Soutien']
};
let token = localStorage.getItem('token'), me, servers = [], cur = null, chan = null, socket, regEmail = '';

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Erreur');
  return d;
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2600); }
const badges = u => `<span class="bds">${(u.badges || []).map(k => `<span class="bd" title="${BADGES[k][1]}">${BADGES[k][0]}</span>`).join('')}</span>`;
const avatar = u => `<div class="av" style="background:hsl(${[...u.username].reduce((a, c) => a + c.charCodeAt(0), 0) * 37 % 360} 70% 70%)">${esc(u.username[0].toUpperCase())}</div>`;

function ask(title, fields, ok = 'Valider', note = '') {
  return new Promise(res => {
    const m = $('#modal');
    m.innerHTML = `<form class="card"><h3>${title}</h3>${note ? `<p class="muted">${note}</p>` : ''}
      ${fields.map(f => `<label>${f.label}<input name="${f.name}" placeholder="${f.ph || ''}" ${f.value ? `value="${esc(f.value)}"` : ''} autocomplete="off"></label>`).join('')}
      <div class="row"><button type="button" class="ghost" id="mc">Fermer</button>${ok ? `<button class="btn">${ok}</button>` : ''}</div></form>`;
    m.showModal();
    m.querySelector('#mc').onclick = () => { m.close(); res(null); };
    m.querySelector('form').onsubmit = e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); m.close(); res(v); };
  });
}

// ---------- Authentification ----------
function showAuth(mode = 'login') {
  $('#app').hidden = true; $('#auth').hidden = false;
  const forms = {
    login: `<h1>Content de te revoir</h1><p class="muted">Connecte-toi à Nocturne.</p>
      <label>Email ou pseudo<input name="login" required></label>
      <label>Mot de passe<input name="password" type="password" required></label>
      <div class="err"></div><button class="btn">Se connecter</button>
      <button type="button" class="link" data-go="register">Créer un compte</button>`,
    register: `<h1>Créer un compte</h1><p class="muted">On t'envoie un code de vérification par email.</p>
      <label>Email<input name="email" type="email" required></label>
      <label>Pseudo<input name="username" required></label>
      <label>Mot de passe (8 caractères min.)<input name="password" type="password" minlength="8" required></label>
      <div class="err"></div><button class="btn">Recevoir mon code</button>
      <button type="button" class="link" data-go="login">J'ai déjà un compte</button>`,
    code: `<h1>Vérifie ton email</h1><p class="muted">Entre le code à 6 chiffres envoyé à ${esc(regEmail)}.</p>
      <label>Code<input name="code" inputmode="numeric" maxlength="6" required autofocus></label>
      <div class="err"></div><button class="btn">Valider</button>
      <button type="button" class="link" data-go="register">Changer d'email</button>`
  };
  $('#auth').innerHTML = `<form class="card">${forms[mode]}</form>`;
  $('#auth').querySelectorAll('[data-go]').forEach(b => b.onclick = () => showAuth(b.dataset.go));
  $('#auth form').onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target)), err = $('#auth .err');
    try {
      if (mode === 'register') { await api('/register', 'POST', v); regEmail = v.email; showAuth('code'); return; }
      const d = await api(mode === 'code' ? '/verify' : '/login', 'POST', mode === 'code' ? { email: regEmail, code: v.code } : v);
      token = d.token; localStorage.setItem('token', token); me = d.user; start();
    } catch (x) { err.textContent = x.message; }
  };
}

// ---------- Application ----------
async function start() {
  $('#auth').hidden = true; $('#app').hidden = false;
  socket = io({ auth: { token } });
  socket.on('message', m => { if (chan && m.channelId === chan.id) { addMsg(m); } });
  socket.on('deleted', d => document.querySelector(`[data-mid="${d.id}"]`)?.remove());
  socket.on('connect_error', logout);
  servers = await api('/servers');
  const inv = sessionStorage.getItem('invite');
  if (inv) {
    sessionStorage.removeItem('invite'); history.replaceState({}, '', '/');
    try { const s = await api('/join', 'POST', { code: inv }); servers = await api('/servers'); toast('Tu as rejoint ' + s.name); await openServer(s.id); renderAll(); return; }
    catch (x) { toast(x.message); }
  }
  if (servers[0]) await openServer(servers[0].id);
  renderAll();
}
function logout() { localStorage.removeItem('token'); location.href = '/'; }

async function openServer(sid) {
  cur = await api('/servers/' + sid);
  await openChannel(cur.channels[0]);
}
async function openChannel(c) {
  chan = c;
  socket.emit('open', { channelId: c.id });
  const msgs = await api(`/channels/${c.id}/messages`);
  renderAll();
  msgs.forEach(addMsg);
}
function renderAll() {
  const isC = me.role === 'creator';
  const link = s => `${location.origin}/invite/${s.customSlug || s.inviteCode}`;
  $('#app').innerHTML = `
    <nav class="rail">
      ${servers.map(s => `<button class="srv ${cur?.id === s.id ? 'on' : ''}" data-s="${s.id}" title="${esc(s.name)}">${esc(s.name.slice(0, 2).toUpperCase())}</button>`).join('')}
      <button class="srv add" id="add" title="Créer ou rejoindre">+</button>
      ${isC ? '<button class="srv shield" id="adm" title="Panneau créateur">🛡️</button>' : ''}
    </nav>
    <aside class="side">
      ${cur ? `<header><h2>${esc(cur.name)} ${cur.customSlug ? '<span title="Serveur vérifié">✅</span>' : ''}</h2>
        <div class="tools"><button id="inv">Inviter</button>
        ${cur.ownerId === me.id && !cur.customSlug ? '<button id="vr">Lien perso</button>' : ''}
        ${cur.ownerId === me.id || isC ? '<button id="nc">+ Salon</button>' : ''}</div></header>
        <div class="chans">${cur.channels.map(c => `<button class="chan ${chan?.id === c.id ? 'on' : ''}" data-c="${c.id}"># ${esc(c.name)}</button>`).join('')}</div>`
      : '<div class="chans"></div>'}
      <div class="me">${avatar(me)}<div><b>${esc(me.username)}</b>${badges(me)}</div>
        <button class="link" id="out" style="margin-left:auto">Quitter</button></div>
    </aside>
    <section class="main">
      ${chan ? `<header># ${esc(chan.name)}</header><div class="msgs" id="msgs"></div>
        <div class="composer"><input id="txt" placeholder="Écrire dans #${esc(chan.name)}" maxlength="2000" autocomplete="off"></div>`
      : `<div class="empty"><h3>Aucun serveur</h3><p class="muted">Crée ton serveur ou rejoins-en un avec un lien d'invitation grâce au bouton +.</p></div>`}
    </section>
    <aside class="members">${cur ? `<h4>Membres — ${cur.members.length}</h4>${cur.members.map(u =>
      `<div class="mem">${avatar(u)}<div><b>${esc(u.username)}</b>${badges(u)}</div></div>`).join('')}` : ''}</aside>`;

  document.querySelectorAll('[data-s]').forEach(b => b.onclick = async () => { await openServer(b.dataset.s); });
  document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => openChannel(cur.channels.find(c => c.id === b.dataset.c)));
  $('#out').onclick = logout;
  $('#add').onclick = addOrJoin;
  if (isC) $('#adm').onclick = openAdmin;
  if (cur) {
    $('#inv').onclick = () => ask('Inviter des amis', [{ name: 'l', label: 'Lien d\'invitation', value: link(cur) }], '').then(() => {});
    $('#vr')?.addEventListener('click', requestSlug);
    $('#nc')?.addEventListener('click', async () => {
      const v = await ask('Nouveau salon', [{ name: 'name', label: 'Nom du salon' }], 'Créer'); if (!v) return;
      try { await api(`/servers/${cur.id}/channels`, 'POST', v); await openServer(cur.id); } catch (x) { toast(x.message); }
    });
  }
  const t = $('#txt');
  if (t) t.onkeydown = e => { if (e.key === 'Enter' && t.value.trim()) { socket.emit('message', { channelId: chan.id, text: t.value }); t.value = ''; } };
}
function addMsg(m) {
  const box = $('#msgs'); if (!box) return;
  const can = m.authorId === me.id || me.role === 'creator';
  const d = document.createElement('div');
  d.className = 'msg'; d.dataset.mid = m.id;
  d.innerHTML = `${avatar(m.author)}<div><div class="meta"><b>${esc(m.author.username)}</b>${badges(m.author)}
    <time>${new Date(m.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</time>
    ${can ? '<button class="del">supprimer</button>' : ''}</div><p>${esc(m.text)}</p></div>`;
  d.querySelector('.del')?.addEventListener('click', () => api('/messages/' + m.id, 'DELETE').catch(x => toast(x.message)));
  box.appendChild(d); box.scrollTop = box.scrollHeight;
}

async function addOrJoin() {
  const v = await ask('Ajouter un serveur', [
    { name: 'name', label: 'Créer : nom du serveur', ph: 'Ma bande' },
    { name: 'code', label: 'ou rejoindre : lien ou code d\'invitation', ph: 'mon-serveur' }
  ], 'Continuer');
  if (!v) return;
  try {
    let s;
    if (v.code?.trim()) s = await api('/join', 'POST', { code: v.code.trim().split('/').pop() });
    else if (v.name?.trim()) s = await api('/servers', 'POST', { name: v.name });
    else return;
    servers = await api('/servers'); await openServer(s.id);
  } catch (x) { toast(x.message); }
}
async function requestSlug() {
  const v = await ask('Vérification du serveur', [{ name: 'slug', label: 'Lien souhaité', ph: 'mon-serveur' }], 'Envoyer la demande',
    `Le lien sera ${location.origin}/invite/ton-code une fois la demande validée par le créateur.`);
  if (!v) return;
  try { await api(`/servers/${cur.id}/verify-request`, 'POST', v); toast('Demande envoyée au créateur'); } catch (x) { toast(x.message); }
}

// ---------- Panneau créateur ----------
async function openAdmin(tab = 'users') {
  if (typeof tab !== 'string') tab = 'users';
  const o = await api('/admin/overview'), d = $('#admin');
  const rows = {
    users: o.users.map(u => `<div class="item">${avatar(u)}<div class="grow"><b>${esc(u.username)}</b> ${u.banned ? '<span class="tag red">banni</span>' : ''}</div>
      <span class="bds">${Object.keys(BADGES).map(k => `<span class="bd ${u.badges.includes(k) ? 'on' : ''}" data-badge="${k}" data-u="${u.id}" title="${BADGES[k][1]}">${BADGES[k][0]}</span>`).join('')}</span>
      ${u.role === 'creator' ? '' : u.banned ? `<button class="ghost" data-unban="${u.id}">Débannir</button>` : `<button class="ghost danger" data-ban="${u.id}">Bannir</button>`}</div>`),
    servers: o.servers.map(s => `<div class="item"><div class="grow"><b>${esc(s.name)}</b> ${s.customSlug ? `<span class="tag">/invite/${esc(s.customSlug)}</span>` : ''}
      <div class="muted">${s.memberCount} membre(s)</div></div><button class="ghost" data-open="${s.id}">Ouvrir</button>
      <button class="ghost danger" data-del="${s.id}">Supprimer</button></div>`),
    requests: o.requests.map(r => `<div class="item"><div class="grow"><b>${esc(r.serverName)}</b> demande <span class="tag">/invite/${esc(r.slug)}</span>
      <div class="muted">par ${esc(r.byName)}</div></div><button class="btn" data-ok="${r.id}">Accepter</button><button class="ghost danger" data-no="${r.id}">Refuser</button></div>`)
  };
  d.innerHTML = `<div class="card"><h3>Panneau créateur</h3>
    <div class="tabs">${[['users', 'Utilisateurs'], ['servers', 'Serveurs'], ['requests', `Demandes (${o.requests.length})`]].map(([k, l]) =>
      `<button class="ghost ${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div class="list">${rows[tab].join('') || '<p class="muted">Rien ici pour le moment.</p>'}</div>
    <div class="row"><button class="ghost" id="ax">Fermer</button></div></div>`;
  if (!d.open) d.showModal();
  const run = async (fn) => { try { await fn(); } catch (x) { toast(x.message); } openAdmin(tab); };
  d.querySelector('#ax').onclick = async () => { d.close(); servers = await api('/servers'); renderAll(); };
  d.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => openAdmin(b.dataset.tab));
  d.querySelectorAll('[data-badge]').forEach(b => b.onclick = () => run(() => api('/admin/badge', 'POST', { userId: b.dataset.u, badge: b.dataset.badge })));
  d.querySelectorAll('[data-ban]').forEach(b => b.onclick = async () => {
    const reason = prompt('Raison du ban ?') ?? null; if (reason === null) return;
    run(() => api('/admin/ban', 'POST', { userId: b.dataset.ban, reason }));
  });
  d.querySelectorAll('[data-unban]').forEach(b => b.onclick = () => run(() => api('/admin/unban', 'POST', { userId: b.dataset.unban })));
  d.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirm('Supprimer ce serveur ?') && run(async () => {
    await api('/admin/server-delete', 'POST', { serverId: b.dataset.del }); if (cur?.id === b.dataset.del) { cur = chan = null; }
  }));
  d.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { d.close(); servers = await api('/servers'); await openServer(b.dataset.open); });
  d.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => run(() => api('/admin/requests/' + b.dataset.ok, 'POST', { approve: true })));
  d.querySelectorAll('[data-no]').forEach(b => b.onclick = () => run(() => api('/admin/requests/' + b.dataset.no, 'POST', { approve: false })));
}

// ---------- Démarrage ----------
(async () => {
  const m = location.pathname.match(/^\/invite\/([\w-]+)/);
  if (m) sessionStorage.setItem('invite', m[1].toLowerCase());
  if (token) { try { me = (await api('/me')).user; return start(); } catch { localStorage.removeItem('token'); token = null; } }
  showAuth(m ? 'register' : 'login');
})();
