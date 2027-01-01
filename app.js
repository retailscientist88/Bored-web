'use strict';
const $ = q => document.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const MOOD = { bored: 'Bored', vent: 'Need to vent', laugh: 'Want a laugh', company: 'Just company' };
const AGES = ['18–24', '25–29', '30–34', '35–39', '40–44', '45–49', '50–54', '55–59', '60+'];
const STEP = ['Interests', 'First name', 'Photo', 'Full name'];
const OPEN = ['What made you smile today?', 'Tea or coffee, and why?', 'Two truths and a lie. You start?'];
const seal = o => o.checked ? '<span class="tag ok">✓ ID checked</span>' : '';
const details = o => `<div class="card"><dl><dt>Name</dt><dd>${esc(o.full)}</dd><dt>Gender</dt><dd>${esc(o.gender)}</dd><dt>Age range</dt><dd>${esc(o.age)}</dd></dl><p class="s">From your ID, so these can't be edited.</p></div>`;
const areaName = id => (UaeMap.AREA[id] || {}).name || '';
const SAY = {
  offline: 'No connection. Check your internet and try again.', slow_down: 'That\'s a lot at once. Wait a moment and try again.',
  invalid_credentials: 'That email and password don\'t match.', user_already_exists: 'There\'s already an account with that email. Sign in instead.', email_exists: 'There\'s already an account with that email. Sign in instead.',
  weak_password: 'Choose a longer password, at least 8 characters.', validation_failed: 'Check the email address.', email_address_invalid: 'Check the email address.',
  confirm_on: 'The host needs to turn off email confirmation on the server.', signup_disabled: 'New accounts are switched off on the server.', over_request_rate_limit: 'Too many tries. Wait a few minutes.',
  otp_expired: 'That code is wrong or has expired. Check the newest email, or send a new code.', same_password: 'That\'s already your password. Choose a different one.',
  no_answer: 'Halo got no answer, so your password may or may not have changed. Try again with the same new password.', unfinished: 'Some earlier changes weren\'t finished. Use one of the new passwords you tried before.', no_key: 'Halo couldn\'t move your chat key, so your password hasn\'t changed. Sign out, sign in again and retry.',
  bad_code: 'Halo isn\'t taking new people right now.', alias_taken: 'Someone already uses that alias. Try another.',
  adults_only: 'Halo is for people 18 and over.', not_available: 'They\'ve just become unavailable.', wave_gone: 'That wave has faded.', chat_over: 'Time\'s up for this chat.',
  no_chat: 'This chat has ended.', not_live: 'Your light has gone off.', not_revealed: 'You both need to share all four details first.', need_photo: 'Add a photo first, under You.',
  need_id: 'Check your ID first. It\'s under You.', already_checked: 'Your ID is already checked.', check_yours: 'Check your own ID first, so you know it works.', no_store: 'This browser won\'t let Halo keep your chat key. Leave private browsing, or try another browser.', bad_words: 'Choose an alias without abusive words.', no_pub: 'They need to open the new version of Halo before you can message them.', not_encrypted: 'Close Halo fully and open it again to get the latest version.',
  they_asked: 'They\'ve already asked you. Choose Accept or Not now.', no_request: 'That request isn\'t waiting any more.', keys_changed: 'Another phone is changing your password too. Wait a moment and try again.'
};
const say = e => SAY[e && e.code] || (/check constraint|too long/.test(e && e.message) ? 'Something there is too long or not allowed.' : 'Something went wrong. Try again.');

let S = null;                          // the latest answer from the server
let skew = 0;                          // server clock minus this phone's clock
let view = 'load', chatId = null, shown = null, drawn = '';
let draft = '', msgs = [], lastId = 0, pending = [], newMood = '', mins = 45, myArea = '', picked = new Set(), mapMode = 'find', region = '', pinned = '', busy = false, idv = null, form = {}, locked = false, bio = false, offer = 0, away = 0;
// Who is resetting, where the last code went and when, whether a fingerprint was just given, until when fingerprint unlock may be turned on, and whether a password is being saved.
let resetTo = '', sentTo = '', sentAt = 0, proven = false, lockUntil = 0, saving = false;
const MAIL = () => !!window.HALO.mail;
let theme = '';
try { theme = localStorage.getItem('halo-theme') || ''; myArea = localStorage.getItem('halo-area') || ''; if (!UaeMap.AREA[myArea]) myArea = ''; } catch {}
const now = () => Date.now() + skew;
// Photos are fetched once per version and kept on this phone until sign-out.
const PICS = {};
const pic = o => (o && o.photo_v && PICS[o.photo_v]) || '';
async function pics() {
  for (const [o, id] of [[S.me, null], ...S.chats.map(c => [c.other, c.id])]) {
    if (!o.photo_v || PICS[o.photo_v] !== undefined) continue;
    PICS[o.photo_v] = '';
    try {
      PICS[o.photo_v] = safePhoto(await Server.call('photo', { p_chat: id }));
      if (view === 'chats' || (view === 'you' && !id)) { if (view === 'you') { const e = $('#pho'); if (e) e.outerHTML = `<img class="pho" id="pho" src="${pic(o)}" alt="Your photo">`; } else draw(); }
      else if (view === 'chat') chatHead(); else if (view === 'over') draw();
    } catch { delete PICS[o.photo_v]; }
  }
}
const chat = () => S && S.chats && S.chats.find(c => c.id === chatId);
const nameOf = o => o.full || o.first || o.alias;
const clock = t => { const s = Math.max(0, Math.ceil((Date.parse(t) - now()) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------- Notifications
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const HOMED = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const CAN = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let worker = null, sub = null, pushKey = '', subKnown = false;
if ('serviceWorker' in navigator) worker = navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);
const notified = () => !!(sub && S && S.me && S.me.push);
const un64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const k64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tell = x => Server.call('push_on', { p_endpoint: x.endpoint, p_p256dh: k64(x.getKey('p256dh')), p_auth: k64(x.getKey('auth')) });
// Fetched ahead of time, because iPhones allow the question only straight after a tap.
let prepared = null;
async function prepare() {
  if (!CAN) return;
  try {
    const w = await worker; if (!w) return;
    pushKey = await Server.call('push_key') || ''; sub = await w.pushManager.getSubscription();
    // Phones sometimes renew the address, and the server may have dropped an old one.
    if (sub && Notification.permission === 'granted') { await tell(sub); await sync(); } else sub = null;
    subKnown = true; bells();
  } catch {}
}
async function notifyOn() {
  if (!CAN || Notification.permission === 'denied') return A.nohelp();
  if (!pushKey) { toast('Notifications aren\'t ready yet. Try again in a moment.'); prepare(); return; }
  try {
    if (await Notification.requestPermission() !== 'granted') return A.nohelp();
    sub = await (await worker).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: un64(pushKey) });
    await tell(sub); await sync(); bells(); toast('Notifications are on.');
  } catch (e) { sub = null; e.code ? oops(typeof e.code === 'string' ? e : {}) : toast('Your browser couldn\'t turn on notifications.'); }
}
// Works before the app has loaded, such as on the lock screen. Without a session only the browser's side ends, and the server drops the address at the next push.
async function notifyOff() {
  let x = sub; sub = null;
  try { x ||= await (await navigator.serviceWorker.getRegistration()).pushManager.getSubscription(); } catch {}
  if (!x) return;
  if (Server.signedIn) try { await Server.call('push_off', { p_endpoint: x.endpoint }); } catch {}
  try { await x.unsubscribe(); } catch {}
}
const bell = () => `<div class="row card slim" id="bell"><span class="g"><b id="lb">Notify me of waves and messages</b><br><span class="s">${notified() ? 'You can lock your phone. You\'ll stay visible while your light is on.' : 'You\'ll also stay visible after you leave Halo, while your light is on.'}</span></span><button type="button" class="sw" role="switch" aria-checked="${notified()}" aria-labelledby="lb" data-a="bell"></button></div>`;
// Shows the switch's new state. Under You only the switch changes, so nothing typed there is lost.
function bells() { if (view === 'you') { const e = $('#bell'); if (e) e.outerHTML = bell(); } else if (view === 'chat') bubbles(); else if (['mood', 'near', 'chats'].includes(view)) draw(); }
// One line offering notifications, in the first private chat with a message in it. Once closed, it never comes back on this phone.
const NUDGE = 'halo-nudge';
function nudge() {
  if (view !== 'chat' || !CAN || !subKnown || notified() || Notification.permission === 'denied' || !(pending.length || msgs.some(m => m.kind !== 'sys'))) return '';
  try {
    const at = localStorage.getItem(NUDGE); if (at === 'no') return '';
    if (at !== chatId) { if (at && S.chats.some(c => c.id === at)) return ''; localStorage.setItem(NUDGE, chatId); }
  } catch { return ''; }
  return '<div class="nudge"><span class="g">Get told when they reply</span><button type="button" class="link" data-a="bell">Turn on</button><button type="button" class="x" data-a="nonudge" aria-label="Don\'t show this again">✕</button></div>';
}
// Once a chat is on screen, its notification has done its job.
const hush = async () => { try { for (const n of await (await worker).getNotifications({ tag: 'halo-message' })) n.close(); } catch {} };
// Someone tapped a message notification. It waits here until Halo is unlocked and up to date.
let toChats = location.search === '?open=chats';
if (toChats) history.replaceState(history.state, '', location.pathname + location.hash);
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (!e.data || e.data.open !== 'chats') return; toChats = true; if (!document.hidden && Server.signedIn) sync().catch(() => {}); });
function news() {
  toChats = false; const u = S.chats.filter(c => c.unread);
  // Already reading the right chat.
  if (view === 'chat' && (!u.length || (u.length === 1 && u[0].id === chatId))) return false;
  if (u.length === 1) openChat(u[0].id, 'chats'); else go('chats');
  return true;
}

// ---------- Drawing
const root = document.documentElement, night = matchMedia('(prefers-color-scheme:dark)');
const paint = () => root.toggleAttribute('data-dark', (theme || (night.matches ? 'dark' : 'light')) === 'dark');
night.addEventListener('change', paint); paint();

const safePhoto = p => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p || '') ? p : '';
function pane(lit, level = 0, photo = '') {
  const h = [42, 34, 26, 0, 0][level], pic = level > 2 && safePhoto(photo);
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="${lit ? '#ffd35c' : 'var(--off)'}"/>${lit ? `<circle cx="82" cy="60" r="26" fill="#ffe69a"/>${pic ? `<image href="${pic}" width="100" height="100" preserveAspectRatio="xMidYMid slice"/>` : '<g fill="#d9772b"><path d="M18 100q2-26 32-26t32 26z"/><ellipse cx="50" cy="54" rx="16" ry="19"/></g>'}<rect width="100" height="${h}" fill="#ff8f80"/>${[12, 24, 36].filter(y => y < h).map(y => `<path d="M0 ${y}h100" stroke="#f07565" stroke-width="2"/>`).join('')}` : '<path d="M50 0v100M0 46h100" stroke="#8d82ff55" stroke-width="3"/>'}<rect x="2" y="2" width="96" height="96" fill="none" stroke="var(--frame)" stroke-width="4"/></svg>`;
}
const roomPic = n => `<svg viewBox="0 0 220 88" aria-hidden="true"><rect width="220" height="88" fill="${n ? '#ffd35c' : 'var(--off)'}"/>${n ? '<circle cx="110" cy="20" r="34" fill="#ffe69a"/>' + [36, 84, 134, 184].slice(0, n).map((x, i) => `<g fill="${['#d9772b', '#c4621f', '#e58a3c', '#c4621f'][i]}"><circle cx="${x}" cy="46" r="12"/><path d="M${x - 21} 88q2-26 21-26t21 26z"/></g>`).join('') + '<path d="M110 0v14" stroke="#2a1fa8" stroke-width="3"/><path d="M96 24q0-12 14-12t14 12z" fill="#ff6f5e"/>' : ''}<rect x="2" y="2" width="216" height="84" fill="none" stroke="var(--frame)" stroke-width="4"/></svg>`;
const FACE = { bored: ['#bfe3ff', '<path d="M20 26h8M36 26h8M22 42h20"/>'], vent: ['#ffb0a3', '<path d="M18 22l9 4M46 22l-9 4"/><ellipse cx="32" cy="42" rx="7" ry="6" fill="#17132b"/>'], laugh: ['#ffcf4d', '<path d="M18 27q5-7 10 0M36 27q5-7 10 0"/><path d="M20 37h24q-2 13-12 13t-12-13z" fill="#17132b"/>'], company: ['#d9d2ff', '<path d="M23 24v3M41 24v3M21 38q11 10 22 0"/>'] };
const moodPic = k => `<svg viewBox="0 0 64 64" fill="none" stroke="#17132b" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="${FACE[k][0]}" stroke="none"/>${FACE[k][1]}</svg>`;
const btn = (a, t, c = '', x = '') => `<button type="button" class="btn ${c}" data-a="${a}" ${x}>${t}</button>`;
const back = a => `<button type="button" class="back" data-a="${a}" aria-label="Back">‹</button>`;
const field = (id, label, x = '', hint = '') => `<div class="f"><label for="${id}">${label}</label><input class="field" id="${id}" ${x}>${hint ? `<span class="s">${hint}</span>` : ''}</div>`;
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const people = () => (S.live || []).filter(p => !picked.size || picked.has(p.area));
const counts = () => (S.live || []).reduce((t, p) => { if (p.area) t[p.area] = (t[p.area] || 0) + 1; return t; }, {});

function building(list, mode) {
  // mode: 0 picture only, 1 live
  const spots = [1, 3, 8, 5, 0, 7, 2, 6], at = {};
  list.forEach((p, i) => { at[i < 8 ? spots[i] : i + 1] = p; });
  const total = Math.max(9, Math.ceil((list.length + 1) / 3) * 3);
  let h = '';
  for (let i = 0; i < total; i++) {
    const p = at[i];
    h += p ? (mode ? `<button type="button" class="w" data-a="peek:${esc(p.id)}" aria-label="${esc(p.alias)}, ${esc(p.gender)}, ${esc(p.age)}, free to talk">${pane(1)}${esc(p.alias)}</button>` : `<div class="w">${pane(1)}</div>`)
      : mode && i === 4 ? `<div class="w me">${pane(1)}You</div>` : `<div class="w off">${pane(0)}${mode ? '&nbsp;' : ''}</div>`;
  }
  const n = mode ? Math.min(4, 1 + S.room) : 4;
  return `<div class="bld"><i class="tank"></i><i class="mast"></i><div class="fl">${h}</div><div class="gr">${mode ? `<button type="button" class="w" data-a="room">${roomPic(n)}Open room</button>` : `<div class="w">${roomPic(n)}</div>`}<div class="door"></div></div></div>`;
}

const LOGO = '<h1 class="logo"><img class="day" src="icons/logo.svg" alt="Halo"><img class="night" src="icons/logo-dark.svg" alt="Halo"></h1>';
const V = {
  load: () => `<div class="pad" style="justify-content:center;align-items:center">${LOGO}<p>Opening…</p></div>`,
  nowhere: () => '<div class="pad"><h1>Halo isn\'t connected yet</h1><p>The host still needs to connect this page to a server.</p></div>',
  locked: () => `<div class="pad" style="justify-content:center;align-items:center;text-align:center">${LOGO}<h2>Halo is locked</h2><p>Use your fingerprint, face or screen lock.</p><div style="width:100%;display:grid;gap:8px">${btn('unlock', 'Unlock')}${btn('signout', 'Sign in with password', 'alt')}</div></div>`,
  offline: () => `<div class="pad"><h2>Can't reach Halo</h2><p>Check your internet connection.</p>${btn('retry', 'Try again')}</div>`,
  removed: () => `<div class="pad"><h2>You no longer have access</h2><p>This account was removed from Halo.</p>${btn('signout', 'Sign out', 'alt')}</div>`,
  welcome: () => `<div class="pad" style="flex:none;padding-bottom:26px">${LOGO}<h2 class="lead">Find someone who's free to talk right now</h2><p>Halo connects people who are free at the same moment. Stay anonymous for as long as you like.</p>${btn('go:signup', 'Sign up')}${btn('go:signin', 'Sign in', 'alt')}</div>${building([1, 2, 3], 0)}`,
  signup: () => account('signup', 'Create your account', 'Sign up', 'new-password', MAIL() ? 'At least 8 characters.' : 'At least 8 characters. Halo can\'t email you a reset yet, so save it somewhere safe.'),
  signin: () => account('signin', 'Welcome back', 'Sign in', 'current-password', MAIL() ? '' : 'Halo can\'t email you a reset yet, so keep your password somewhere safe.'),
  forgot: () => `<form class="pad" data-f="forgot"><div class="row">${back('go:signin')}<img src="icons/mark.svg" alt="" style="width:44px;margin-left:auto"></div><h2>Reset your password</h2><p>We'll email you a code.</p>${field('a-email', 'Email', 'type="email" required autocomplete="username" inputmode="email"')}<div class="card"><h3>Older messages may not open</h3><p class="s">Halo can't read your encrypted messages, so it can't recover them after a reset. Still signed in on a phone with fingerprint or face unlock? Try Change password there first, under You. If it doesn't ask for your current password, you'll keep them.</p></div><p class="err" id="err" role="alert"></p><div class="end"><button class="btn">Send me a code</button>${btn('havecode', 'I already have a code', 'alt')}</div></form>`,
  reset: () => `<form class="pad" data-f="reset"><div class="row">${back('go:forgot')}<img src="icons/mark.svg" alt="" style="width:44px;margin-left:auto"></div><h2>Check your email</h2><p id="sent" style="overflow-wrap:anywhere">${sentLine()}</p>
${field('r-code', 'Code', 'required inputmode="numeric" autocomplete="one-time-code"')}<button type="button" class="link" id="again" data-a="again" style="justify-self:start;align-self:start;padding:0"></button>
${field('r-pass', 'New password', 'type="password" required minlength="8" autocomplete="new-password"', 'At least 8 characters. After this, older messages may not open.')}
<p class="err" id="err" role="alert"></p><div class="end"><button class="btn">Save and sign in</button></div></form>`,
  password: () => `<form class="pad" data-f="password"><div class="row">${back('go:you')}<h2 class="g">Change password</h2></div><p>You'll keep your messages. Other phones will need the new password to sign in again.</p>
${proven ? '' : field('p-old', 'Current password', 'type="password" required autocomplete="current-password"', Lock.on(S.me.id) ? 'Needed this time so your older messages stay readable.' : '')}${field('p-new', 'New password', 'type="password" required minlength="8" autocomplete="new-password"', 'At least 8 characters.')}
<p class="err" id="err" role="alert"></p><div class="end"><button class="btn">Save new password</button></div></form>`,
  addlock: () => `<form class="pad" data-f="addlock"><div class="row">${back('go:you')}<h2 class="g">Fingerprint or face unlock</h2></div><p>Type your password first, so nobody else can turn this on.</p>${field('p-old', 'Current password', 'type="password" required autocomplete="current-password"')}<p class="err" id="err" role="alert"></p><div class="end"><button class="btn">Continue</button></div></form>`,
  join: () => `<form class="pad" data-f="join"><img src="icons/mark.svg" alt="" style="width:64px"><h2>Set up your window</h2><p>Others first see only your alias, gender and age range.</p>
${field('j-alias', 'Alias', 'required minlength="2" maxlength="14" autocomplete="off"', 'Don\'t use your real name.')}
${idv ? details(idv) + '<button type="button" class="link" data-a="idcheck" style="align-self:start">Scan again</button>' : `<div class="card" style="display:grid;gap:12px"><div><h3>Check your ID</h3><p class="s">${S.need_id ? 'Halo takes your name, gender and age range from your national ID.' : 'Scan your national ID to fill in your name, gender and age range. Your host will need everyone to do this soon.'} The pictures never leave your phone.</p></div>${btn('idcheck', 'Scan my ID')}</div>`}
${idv || S.need_id ? '' : `<div class="f"><span class="lab" id="lg">Gender</span><div class="seg" role="radiogroup" aria-labelledby="lg">${['Woman', 'Man', 'Other'].map(g => `<button type="button" role="radio" aria-checked="false" data-a="pick:j-gender:${g}">${g}</button>`).join('')}</div><input type="hidden" id="j-gender"></div>
<div class="f"><label for="j-age">Age range</label><select class="field" id="j-age" required><option value="">Choose</option>${AGES.map(a => `<option>${a}</option>`).join('')}</select></div>`}
<h3>Hidden until you both agree to share</h3>
${field('j-int', 'Interests', 'required maxlength="120" placeholder="Hiking, jazz, crosswords"')}
${idv || S.need_id ? '' : field('j-first', 'First name', 'required maxlength="40" autocomplete="given-name"') + field('j-full', 'Full name', 'required maxlength="80" autocomplete="name"')}
<label class="check"><input type="checkbox" id="j-adult"> <span>I'm 18 or over, and these details are true.</span></label>
<p class="s">One-to-one chats are end-to-end encrypted: only the two of you can read them. Whoever runs this server could technically see the rest, such as names, photos and the open room.</p>
<p class="err" id="err" role="alert"></p><div class="end"><button class="btn" ${S.need_id && !idv ? 'disabled' : ''}>Join Halo</button></div><button type="button" class="link" data-a="signout">Sign out</button></form>`,
  mood: () => S.need_id && !S.me.checked ? `<div class="pad"><h2>Check your ID to go on</h2><p>Your host now asks everyone to scan their national ID and take a selfie. It takes about a minute.</p><p>Your name, gender and age range will come from the card. The pictures never leave your phone.</p><div class="end">${btn('idcheck', 'Scan my ID')}</div></div>` : `<form class="pad" data-f="live"><h2>How are you, ${esc(S.me.alias)}?</h2><div class="moods">${Object.keys(MOOD).map(k => `<button type="button" class="mood" data-a="mood:${k}" aria-pressed="${newMood === k}">${moodPic(k)}${MOOD[k]}</button>`).join('')}</div>
<div class="f"><label for="l-note">A line for others to see (optional)</label><input class="field" id="l-note" value="${esc(draft)}" maxlength="90" autocomplete="off" placeholder="On my third cup of tea"></div>
<div class="f"><span class="lab">Keep my light on for</span><div class="seg">${[30, 45, 60].map(n => `<button type="button" data-a="mins:${n}" aria-pressed="${mins === n}">${n} min</button>`).join('')}</div></div>
${bell()}
<div class="row"><span class="g"><b>Your area</b><br><span class="s">${myArea ? esc(areaName(myArea)) + '. Others see this name while your light is on.' : 'Optional. Helps people find someone to talk to nearby.'}</span></span><button type="button" class="link" data-a="pin">${myArea ? 'Change' : 'Drop a pin'}</button></div>
<button type="button" class="link" data-a="support" style="align-self:start">I need more support than a chat</button>
<p class="err" id="err" role="alert"></p><div class="end"><button class="btn" ${newMood ? '' : 'disabled'}>Switch my light on</button></div></form>`,
  near: () => {
    const l = people();
    return `<div class="pad" style="flex:none;gap:10px;padding-bottom:34px"><div class="row"><span class="on g"><i></i>Your light is on for <b id="tm"></b></span><button type="button" class="pillb" data-a="dark">Go dark</button></div>
<div><h2>${l.length ? plural(l.length, 'person is', 'people are') + ' free to talk' : picked.size ? 'Nobody here yet' : 'Nobody else is on yet'}</h2><p class="s">${l.length ? 'Tap a lit window.' : picked.size ? 'Nobody in ' + (picked.size === 1 ? 'that area' : 'those areas') + ' right now. Try others, or Everyone.' : notified() ? 'You can lock your phone. We\'ll notify you when someone waves.' : 'They\'ll appear here as they join.'}</p></div>${notified() ? '' : bell()}<div class="seg"><button type="button" data-a="all" aria-pressed="${!picked.size}">Everyone</button><button type="button" data-a="find" aria-pressed="${!!picked.size}">${picked.size === 1 ? esc(areaName([...picked][0])) : picked.size ? picked.size + ' areas' : 'Find on map'}</button></div></div>${building(l, 1)}`;
  },
  map: () => {
    const pin = mapMode === 'pin', n = counts(), on = pin ? new Set(pinned ? [pinned] : []) : picked, list = region ? UaeMap.REGION[region].areas : [], found = people().length;
    return `<div class="pad"><div class="row">${back(pin ? 'go:mood' : 'go:near')}<h2 class="g">${pin ? 'Drop your pin' : 'Find people by area'}</h2></div>
<p>${pin ? 'Pick where you\'d like to talk. It doesn\'t have to be where you live.' : 'Tap the places you\'re interested in. Numbers show who\'s free now.'}</p>
${pin ? '<div><button type="button" class="link" data-a="locate" style="padding:0">Use my location</button><p class="s">Your phone finds the nearest area itself. Your exact position is never sent.</p></div>' : ''}
<div class="scroller" role="group" aria-label="Part of the UAE"><button type="button" data-a="part:" aria-pressed="${!region}">All UAE</button>${Object.values(UaeMap.REGION).map(r => `<button type="button" data-a="part:${r.id}" aria-pressed="${region === r.id}">${esc(r.name)}</button>`).join('')}</div>
<div id="map"></div>${region ? `<div class="chips" role="group" aria-label="Areas">${list.map(a => `<button type="button" data-a="area:${a.id}" aria-pressed="${on.has(a.id)}">${esc(a.name)}${n[a.id] ? ` (${n[a.id]})` : ''}</button>`).join('')}</div>` : '<p class="s">Tap a region to zoom in.</p>'}
<div class="end">${pin ? btn('usepin', pinned ? 'Use ' + esc(areaName(pinned)) : 'Choose an area', '', pinned ? '' : 'disabled') + (myArea ? btn('nopin', 'Don\'t show an area', 'alt') : '') : btn('go:near', picked.size ? (found ? 'Show ' + plural(found, 'person', 'people') : 'Nobody there yet') : 'Show everyone') + (picked.size ? btn('all', 'Clear areas', 'alt') : '')}</div></div>`;
  },
  chats: () => {
    const live = c => c.ends_at && !c.over, g = [['Talking now', S.chats.filter(live)], ['Time\'s up', S.chats.filter(c => c.over)], ['Friends', S.chats.filter(c => c.friends && !c.ends_at)], ['Kept talking', S.chats.filter(c => !c.friends && !c.ends_at)]].filter(x => x[1].length);
    return `<div class="pad"><h2>Chats</h2>${bell()}${g.length ? g.map(([t, l]) => `<h3>${t}</h3><div class="card list">${l.map(c => `<button type="button" class="row" style="width:100%;text-align:left" data-a="chat:${esc(c.id)}"><span style="width:56px;flex:none">${pane(1, c.level, pic(c.other))}</span><span class="g"><b>${esc(nameOf(c.other))}</b><br><span class="s">${c.over ? 'Choose whether to keep talking' : c.ends_at ? 'Chat is open' : c.friends ? 'Also known as ' + esc(c.other.alias) : 'You both chose to keep talking'}</span></span>${c.unread ? `<span class="pill" aria-label="${c.unread} unread">${c.unread}</span>` : ''}</button>`).join('')}</div>`).join('') : `<p>Chats appear here once someone waves back.</p>${btn('go:near', 'See who\'s here')}`}</div>`;
  },
  chat: () => `<div class="ch"><button type="button" data-a="leave" class="back" style="margin:0 -8px" aria-label="Back">‹</button><div class="pic" id="pic"></div><div class="g" style="flex:1"><h3 id="nm"></h3><div class="t" id="tm"></div></div>${view === 'room' ? '' : '<button type="button" data-a="more" aria-label="Safety options" style="width:40px;font-size:22px;padding:0">⋮</button>'}</div>${view === 'room' ? '' : '<div class="acts" id="acts"></div>'}<div id="msgs" aria-live="polite"></div><div class="ops" id="ops"></div><form class="cmp" data-f="send"><input class="field" id="msg" maxlength="1000" placeholder="Message" aria-label="Message" autocomplete="off" enterkeyhint="send"><button class="btn">Send</button></form>`,
  room: () => V.chat(),
  over: () => { const c = chat(); return `<div class="pad" style="text-align:center;justify-content:center"><div class="big">${pane(1, c.level, pic(c.other))}</div><h2>Your chat with ${esc(nameOf(c.other))} has ended</h2><p>You'll stay connected only if you both say yes. A no is never shown.</p>${btn('keep:1', 'Keep talking')}${btn('keep:0', 'Leave it here', 'alt')}<button type="button" class="link bad" data-a="more">Report or block</button></div>`; },
  you: () => `<form class="pad" data-f="me"><div class="row">${safePhoto(pic(S.me)) ? `<img class="pho" id="pho" src="${pic(S.me)}" alt="Your photo">` : `<div class="pho" id="pho" style="overflow:hidden">${pane(1)}</div>`}<div class="g"><h2>${esc(S.me.alias)}</h2><p>${esc(S.me.gender)}, ${esc(S.me.age)}</p>${seal(S.me)}</div></div>
<label class="btn alt" for="m-photo" style="text-align:center">${S.me.photo_v ? 'Change photo' : 'Add a photo'}</label><input type="file" id="m-photo" accept="image/*" style="position:absolute;opacity:0;width:1px;height:1px"><p class="s">Others see your photo only after you both agree to share photos.</p>
${field('m-int', 'Interests', `required maxlength="120" value="${esc(S.me.interests)}"`)}${S.me.checked ? details(S.me) : field('m-first', 'First name', `required maxlength="40" value="${esc(S.me.first)}"`) + field('m-full', 'Full name', `required maxlength="80" value="${esc(S.me.full)}"`) + `<div class="card" style="display:grid;gap:12px"><div><h3>Check your ID</h3><p class="s">Takes your name, gender and age range from your national ID, then locks them.${S.me.host ? ' Once yours passes, everyone else will need to do it too.' : ''}</p></div>${btn('idcheck', 'Scan my ID')}</div>`}
<div class="row"><span class="g"><b id="ls">Same gender only</b><br><span class="s">Hides you and them from each other. ${S.need_id ? 'Uses the gender on people\'s IDs.' : 'Uses the gender people chose, which may not be checked.'}</span></span><button type="button" class="sw" role="switch" aria-checked="${S.me.same_only}" aria-labelledby="ls" data-a="same"></button></div>
<p class="err" id="err" role="alert"></p><button class="btn">Save</button>
${bell()}
${bio ? `<div class="row"><span class="g"><b id="lk">Fingerprint or face unlock</b><br><span class="s">${Lock.on(S.me.id) ? 'Halo locks when you leave it for 5 minutes.' : 'Skip typing your password on this phone.'}</span></span><button type="button" class="sw" role="switch" aria-checked="${Lock.on(S.me.id)}" aria-labelledby="lk" data-a="bio"></button></div>` : ''}<span class="lab">Appearance</span><div class="seg">${[['', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, t]) => `<button type="button" data-a="theme:${k}" aria-pressed="${theme === k}">${t}</button>`).join('')}</div>
${S.me.host ? btn('host', 'Members', 'alt') : ''}${btn('support', 'I need more support', 'alt')}${btn('changepass', 'Change password', 'alt')}${Lock.on(S.me.id) ? btn('lock', 'Lock Halo', 'alt') : ''}${btn(Lock.on(S.me.id) ? 'asksignout' : 'signout', 'Sign out', 'alt')}<button type="button" class="link bad" data-a="askdelete">Delete my account</button></form>`,
  host: () => `<div class="pad">${back('go:you')}<h2>Members</h2>
${H.reports.length ? `<h3>Reports</h3><div class="card list">${H.reports.map(r => `<div><b>${esc(r.who)}</b><p>${esc(r.reason)}</p>${r.recent.length ? '<p class="s">Sent from the reporter\'s phone:</p>' : ''}${r.recent.map(m => `<p class="s">${m.them ? esc(r.who) : 'Reporter'}: ${esc(m.body)}</p>`).join('')}${r.who_id ? `<button type="button" class="link bad" data-a="askremove:${esc(r.who_id)}:${esc(r.who)}">Remove ${esc(r.who)}</button>` : '<span class="s">They\'ve deleted their account.</span>'}<button type="button" class="link" data-a="closereport:${r.id}">Close report</button></div>`).join('')}</div>` : ''}
<div class="row"><span class="g"><b id="li">Require the ID check</b><br><span class="s">${S.me.checked ? 'Nobody can join, switch their light on or wave until they pass.' : 'Pass it yourself first, under You. This then switches on by itself.'}</span></span><button type="button" class="sw" role="switch" aria-checked="${!!H.need_id}" aria-labelledby="li" data-a="needid"></button></div>
<h3>${plural(H.members.filter(m => !m.removed).length, 'member', 'members')}</h3><div class="card list">${H.members.map(m => `<div class="row"><span class="g"><b>${esc(m.alias)}</b><br><span class="s">${m.host ? 'Host' : m.removed ? 'Removed' : 'Joined ' + new Date(m.joined).toLocaleDateString()}${m.removed ? '' : m.checked ? '. ID checked' : '. ID not checked'}</span></span>${m.host || m.removed ? '' : `<button type="button" class="link bad" data-a="askremove:${esc(m.id)}:${esc(m.alias)}">Remove</button>`}</div>`).join('')}</div></div>`
};
let H = { members: [], reports: [] };
const account = (f, title, go, auto, hint) => `<form class="pad" data-f="${f}"><div class="row">${back('go:welcome')}<img src="icons/mark.svg" alt="" style="width:44px;margin-left:auto"></div><h2>${title}</h2>${field('a-email', 'Email', 'type="email" required autocomplete="username" inputmode="email"', f === 'signup' && MAIL() ? 'Use one you can open. If you forget your password, we\'ll send a code there.' : '')}${field('a-pass', 'Password', `type="password" required minlength="8" autocomplete="${auto}"`, hint)}${f === 'signin' && MAIL() ? '<button type="button" class="link" data-a="go:forgot" style="align-self:start;padding:0">Forgot your password?</button>' : ''}<p class="err" id="err" role="alert"></p><div class="end"><button class="btn">${go}</button><p style="text-align:center">${f === 'signup' ? 'Already have an account? <button type="button" class="link" data-a="go:signin">Sign in</button>' : 'New to Halo? <button type="button" class="link" data-a="go:signup">Sign up</button>'}</p></div></form>`;
// Links made before sign-up opened, and the one that makes a host, still carry a code.
const invite = () => { let c = ''; try { c = decodeURIComponent(location.hash.slice(1)); } catch {} return /^[A-Za-z0-9-]{6,16}$/.test(c) ? c.toUpperCase() : ''; };

const TABBED = ['near', 'mood', 'map', 'chats', 'you', 'host', 'password', 'addlock'];
const TAB = [['near', 'Nearby', 'M5 21V5l7-3 7 3v16zM9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4'], ['chats', 'Chats', 'M4 5h16v11h-9l-5 4v-4H4z'], ['you', 'You', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-5 3-7 8-7s8 2 8 7z']];
function draw() {
  if (view !== 'reset') Server.dropReset(); if (view !== 'password') proven = false;
  const same = shown === view, v = $('#view'), top = v.scrollTop, at = same && document.activeElement && document.activeElement.dataset.a;
  const note = same && $('#l-note') ? $('#l-note').value : null;
  v.innerHTML = V[view](); v.scrollTop = same ? top : 0; shown = view; drawn = key();
  if (note !== null) $('#l-note').value = note;
  tabs();
  if (view === 'chat' || view === 'room') { $('#msg').value = unsent[spot()] || ''; chatHead(); bubbles(); }
  if (view === 'map') drawMap();
  if (at) { const e = [...document.querySelectorAll('[data-a]')].find(e => e.dataset.a === at); if (e) e.focus({ preventScroll: true }); } else if (!same) v.focus({ preventScroll: true });
  bar(); tick(); guard(); settle();
}
const drawMap = () => { const b = $('#map'); if (b) UaeMap.draw(b, { region, chosen: mapMode === 'pin' ? new Set(pinned ? [pinned] : []) : picked, counts: counts(), pin: mapMode === 'pin' }); };
function tabs() {
  const n = S && S.chats ? S.chats.reduce((t, c) => t + (c.id === chatId && view === 'chat' ? 0 : c.unread), 0) : 0;
  $('#tabs').innerHTML = TABBED.includes(view) ? `<nav class="tabs">${TAB.map(([k, t, d]) => `<button type="button" data-a="go:${k}" ${view === k || (k === 'near' && (view === 'mood' || view === 'map')) || (k === 'you' && ['host', 'password', 'addlock'].includes(view)) ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${t}${k === 'chats' && n ? ` (${n})` : ''}</button>`).join('')}</nav>` : '';
  $('#brand').hidden = !TABBED.includes(view);
  const w = S && S.incoming ? S.incoming.length : 0;
  document.title = n + w ? `(${n + w}) Halo` : 'Halo';
}
// What a screen depends on, so a refresh redraws only when something visible changed.
const key = () => !S || !S.member ? view : JSON.stringify(view === 'mood' ? [S.need_id && !S.me.checked] : view === 'near' ? [S.live, S.room > 0 ? Math.min(S.room, 3) : 0, [...picked], notified()] : view === 'chats' ? [S.chats, notified()] : view === 'map' ? [counts(), mapMode] : view);
function bar() {
  const list = S && S.member && view !== 'load' ? S.incoming.filter(w => Date.parse(w.until) > now()) : [], id = list.map(w => w.wave).join();
  const b = $('#bar'); if (b.dataset.id === id) return; b.dataset.id = id;
  b.innerHTML = list.slice(0, 2).map(w => `<div class="row"><span class="g"><b>${esc(w.alias)} waved</b><br>${esc(w.gender)}, ${esc(w.age)}${w.mood ? ' · ' + MOOD[w.mood] : ''}</span><button type="button" class="n" data-a="answer:${esc(w.wave)}:0">Not now</button><button type="button" class="y" data-a="answer:${esc(w.wave)}:1">Chat</button></div>`).join('');
  if (list.length && navigator.vibrate) navigator.vibrate(80);
}
let toastTimer;
function toast(t) { $('#toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4200); }
let last;
function sheet(h) { if ($('#sheet').hidden) last = document.activeElement; $('#view').inert = $('#tabs').inert = true; $('#sheet').innerHTML = `<div class="sh" role="dialog" aria-modal="true" tabindex="-1">${h}</div>`; $('#sheet').hidden = false; $('.sh').focus({ preventScroll: true }); guard(); settle(); }
// A const, so the browser's own window.close still works.
const close = () => { lockUntil = 0; if ($('#sheet').hidden) return; $('#sheet').hidden = true; $('#sheet').innerHTML = ''; $('#view').inert = $('#tabs').inert = false; guard(); if (last && last.isConnected) last.focus({ preventScroll: true }); };
// Closes a sheet because the person chose to. Staying in Halo opens a chat that started meanwhile.
let held = null;
function dismiss() {
  const id = $('#bye') && held; close(); held = null;
  const c = id && S && S.chats && S.chats.find(x => x.id === id && !x.over); if (c) { openChat(id); toast(c.other.alias + ' is here. Say hello.'); }
}
function go(v) {
  const mail = !['signin', 'signup', 'forgot'].includes(v) ? '' : $('#a-email') ? $('#a-email').value : view === 'reset' ? resetTo : ''; close(); if (S && S.member && v === 'near' && !S.me.live_until) v = 'mood'; if (v !== 'chat' && v !== 'over') chatId = null; view = v; draw();
  if (mail) $('#a-email').value = mail;
}

// ---------- The phone's back button
// The address bar's history holds one entry per level: 0 at the bottom, 1 for a home screen, one more for each screen, sheet or ID check on top.
// Browsers skip entries that were added without a tap, so they're added only while handling one. Going back never adds any.
// An entry holds nothing but its level.
let from = 'near', level = (history.state && history.state.halo) || 0, tapped = false;
if (!history.state) history.replaceState({ halo: 0 }, '');
const UP = { room: 'near', chats: 'near', you: 'near', host: 'you', password: 'you', addlock: 'you', signup: 'welcome', signin: 'welcome', forgot: 'signin', reset: 'forgot' };
const up = v => v === 'chat' || v === 'over' ? from : v === 'map' ? (mapMode === 'pin' ? 'mood' : 'near') : UP[v];
function depth() { let n = 1, v = view; while ((v = up(v))) n++; return n + !$('#sheet').hidden + !!$('#idc'); }
// Adds the missing entries. If there are too many, going back skips them.
function settle() {
  if (!tapped || $('#bye') || (navigator.userActivation && !navigator.userActivation.isActive)) return;
  for (const n = depth(); level < n;) history.pushState({ halo: ++level }, '');
}
addEventListener('popstate', e => {
  // A new # in the address, not a move through Halo's own entries.
  if (!e.state || e.state.halo === undefined) { history.replaceState({ halo: ++level }, ''); return; }
  const was = level; level = e.state.halo;
  if (level >= was) { if ($('#bye')) dismiss(); return; }
  if (saving) { history.go(was - level); return; }
  tapped = false;
  // The invite code stays in older entries, and is no longer needed.
  if (S && S.member && location.hash) history.replaceState(history.state, '', location.pathname + location.search);
  const extra = level - depth() + 1; if (extra > 0) { history.go(-extra); return; }
  if ($('#idc')) IdCheck.cancel(); else if (!$('#sheet').hidden) close(); else if (up(view)) go(up(view));
  else { held = null; return sheet(`<div id="bye"><h2>Leave Halo?</h2></div><p>Press back once more to leave.</p>${btn('close', 'Stay')}${btn('leavehalo', 'Leave', 'alt')}`); }
  if (!level) toast('Press back once more to leave Halo.');
});

// ---------- Chat
// Text typed but not sent, per chat and for the open room. Only in memory, never stored.
const unsent = {}, spot = () => view === 'room' ? 'room' : chatId;
document.addEventListener('input', e => { if (e.target.id === 'msg') unsent[spot()] = e.target.value; });
function chatHead() {
  if (view === 'room') { $('#nm').textContent = 'Open room'; $('#pic').innerHTML = roomPic(Math.min(4, 1 + S.room)); return; }
  const c = chat(); if (!c) return;
  const sig = JSON.stringify([c.level, c.my_offer, c.their_offer, c.friends, c.asked, c.asked_me, nameOf(c.other), c.other.photo_v, !!pic(c.other)]);
  if ($('#acts').dataset.sig === sig) return; $('#acts').dataset.sig = sig;
  $('#nm').textContent = nameOf(c.other); $('#pic').innerHTML = pane(1, c.level, pic(c.other));
  $('#acts').innerHTML = `<button type="button" class="rv" data-a="reveal">${c.level > 3 ? 'All revealed' : c.their_offer > c.level && c.my_offer === c.level ? 'They offered to share' : `Reveal ${c.level} of 4`}</button><button type="button" data-a="friend">${c.friends ? 'Friends ✓' : c.asked_me ? 'Friend request' : c.asked ? 'Request sent' : 'Add friend'}</button>`;
  if ($('#rs')) A.reveal();
  bubbles();
}
const wants = c => `${esc(nameOf(c.other))} wants to be friends`;
const yesno = () => btn('befriend:1', 'Accept') + btn('befriend:0', 'Not now', 'alt');
const askCard = c => c && view === 'chat' && c.asked_me && !c.friends ? `<div class="ask"><p><b>${wants(c)}.</b> Friends stay in your Chats with no time limit.</p><div>${yesno()}</div></div>` : '';
function line(m) {
  const c = chat(), n = c ? nameOf(c.other) : '', [k, i] = m.body.split(':'), what = STEP[i - 1] ? STEP[i - 1].toLowerCase() : '';
  return k === 'offer' ? (c && i <= c.level ? '' : m.mine ? `You offered to share: ${what}. ${n} needs to offer too.` : `${n} offered to share: ${what}. Open Reveal to share yours.`)
    : k === 'shared' ? `You've both shared: ${what}.` : k === 'friend_ask' ? (m.mine ? 'You sent a friend request.' : c && c.asked_me && !c.friends ? '' : `${n} wants to be friends.`) : k === 'friends' ? 'You\'re friends now, so this chat has no time limit.' : '';
}
const risky = t => /whats\s?app|telegram|https?:|www\.|\b(money|bank|cash|crypto|bitcoin|gift ?cards?|loan)\b|(\d[\s().-]*){9,}|\S@\S+\.|\b[\w-]+\.(com|net|org|me|ly|io|app)\b/i.test(t);
function bubbles() {
  const b = $('#msgs'); if (!b) return;
  const low = b.scrollHeight - b.scrollTop - b.clientHeight < 80 || !b.childElementCount;
  const intro = view === 'room' ? 'Everyone with their light on can read this. Messages disappear after 24 hours.' : chat() && chat().ends_at ? 'You have 15 minutes.' + (chat().level ? '' : ' Neither of you can see who the other is.') : '';
  // Messages from before encryption stay above the label, and anything unlocked after it is called out.
  const first = view === 'chat' ? msgs.findIndex(m => m.sealed || m.kind === 'lost') : -2, old = view === 'chat' && msgs.some((m, i) => m.kind === 'text' && !m.sealed && (first < 0 || i < first));
  const label = `<div class="m sys">🔒 ${old ? 'From here on, messages are' : 'Messages are'} end-to-end encrypted. Only the two of you can read them.</div>`;
  b.innerHTML = (view === 'chat' ? old ? '<div class="m sys">These first messages were sent before encryption.</div>' : label : '') + (intro ? `<div class="m sys">${intro}</div>` : '') + msgs.map((m, i) => (old && i === first ? label : '') + (m.kind === 'lost' ? '<div class="m sys">This message can\'t be opened. One of you has reset your password since.</div>' : m.kind === 'sys' ? (line(m) ? `<div class="m sys">${esc(line(m))}</div>` : '') : `<div class="m ${m.mine ? 'me' : ''}">${m.alias && !m.mine ? `<div class="who">${esc(m.alias)}</div>` : ''}${esc(clean(m.body))}</div>${!m.mine && view === 'chat' && risky(m.body) ? '<div class="m warn"><b>Slow down for a second</b>That mentions money, a link, contact details or another app. Scams often start this way. You can say no, or report from the ⋮ menu.</div>' : ''}${view === 'chat' && first >= 0 && i > first && !m.sealed ? '<div class="m warn"><b>This message wasn\'t encrypted</b>Don\'t rely on it being private.</div>' : ''}`)).join('') + (old && first < 0 ? label : '') + pending.map(p => `<div class="m me wait">${esc(clean(p))}</div>`).join('') + nudge() + askCard(chat());
  if (low) b.scrollTop = b.scrollHeight;
  $('#ops').innerHTML = view === 'room' || msgs.some(m => m.mine && m.kind === 'text') || pending.length ? '' : OPEN.map((o, i) => `<button type="button" data-a="open:${i}">${o}</button>`).join('');
}
// Opens encrypted messages. The sender's identity is part of the seal, so a swapped message won't open.
const readable = (list, id) => Promise.all(list.map(async m => {
  const c = S.chats && S.chats.find(x => x.id === id); if (!id || !c || m.kind !== 'text' || !m.body.startsWith('e1:')) return m;
  try { return { ...m, sealed: true, body: await Secret.open(id, m.mine ? S.me.id : c.other.id, c.other.pub, m.body) }; } catch { return { ...m, kind: 'lost', body: '' }; }
}));
let fetching = null, refetch = false;
// If something new arrives while a fetch is under way, it fetches once more, so no message waits for the next refresh.
// A chat isn't read while Halo is out of sight, or the other person's messages would count as read and not notify.
function pull() {
  if (document.hidden && view === 'chat') return Promise.resolve();
  if (fetching) { refetch = true; return fetching; }
  fetching = (async () => {
    do {
      refetch = false;
      const v = view, id = chatId; if (v !== 'chat' && v !== 'room') return;
      const got = v === 'room' ? await Server.call('room_messages', { p_after: lastId }) : await Server.call('chat_messages', { p_chat: id, p_after: lastId });
      if (view !== v || chatId !== id) { refetch = true; continue; }
      const fresh = await readable(got.filter(m => m.id > lastId), id); if (view !== v || chatId !== id) { refetch = true; continue; }
      if (fresh.length) { msgs = msgs.concat(fresh); lastId = fresh[fresh.length - 1].id; }
      const c = chat(); if (c) c.unread = 0;
      if (fresh.length || !$('#msgs').childElementCount) bubbles();
    } while (refetch);
  })().finally(() => { fetching = null; });
  return fetching;
}
// back: the screen that Back leads to. By default, the list if it was opened there, otherwise Nearby.
function openChat(id, back) {
  if (back) from = back; else if (view !== 'chat' && view !== 'over') from = view === 'chats' ? 'chats' : 'near';
  hush(); chatId = id; msgs = []; lastId = 0; pending = []; const c = chat(); if (!c) return go('chats'); go(c.over ? 'over' : 'chat'); if (!c.over) pull().catch(oops);
}
let sending = Promise.resolve();
async function sealed(id, words) {
  const c = S.chats.find(x => x.id === id); if (!c) throw { code: 'no_chat' }; if (!c.other.pub) throw { code: 'no_pub' };
  return Server.call('send_message', { p_chat: id, p_body: await Secret.seal(id, S.me.id, c.other.pub, words) });
}
function send(text) {
  text = text.trim(); if (!text) return;
  if (clean(text) !== text) { toast('Keep it kind. Halo hides abusive words.'); }
  const v = view, id = chatId, at = spot(), who = Server.id; pending.push(text); bubbles(); $('#msgs').scrollTop = 1e9;
  sending = sending.then(async () => {
    try { await (v === 'room' ? Server.call('room_send', { p_body: text }) : sealed(id, text)); }
    catch (e) { if (Server.id === who && !unsent[at]) { unsent[at] = text; if (view === v && chatId === id) $('#msg').value = text; } oops(e); }
    finally { const n = pending.indexOf(text); if (view === v && chatId === id && n >= 0) { pending.splice(n, 1); await pull().catch(() => {}); bubbles(); } }
  });
}

// ---------- Keeping up with the server
let running = null, rerun = false;
function sync() {
  if (locked) return Promise.resolve();
  if (running) { rerun = true; return running; }
  running = (async () => {
    do {
      rerun = false;
      const before = S, who = Server.id, s = await Server.call('halo_state', { p_visible: !document.hidden });
      if (!Server.signedIn || Server.id !== who || locked) return;
      skew = s.now ? Date.parse(s.now) - Date.now() : skew; S = s;
      if (s.member && s.me.pub !== Secret.pub) { await notifyOff(); if (Server.id !== who) return; Server.signOut(); toast('Sign in again to open your encrypted chats.'); return; }
      if (!s.member) { const v = s.removed ? 'removed' : 'join', changed = before && before.need_id !== s.need_id && !idv; if (view !== v || changed) { close(); chatId = null; view = v; draw(); } continue; }
      if (!Server.connected) Server.live(true);
      react(before && before.member ? before : null);
      pics();
    } while (rerun);
  })().finally(() => { running = null; });
  return running;
}
// Shown only when the password was typed a moment ago. Once it's closed or a few minutes old, the password is needed again.
function offerLock() { sheet(`<h2>Skip the password next time?</h2><p>Unlock Halo with your fingerprint, face or screen lock. Your phone does the checking, and your password is never saved.</p>${btn('bio', 'Turn it on')}${btn('close', 'Not now', 'alt')}`); lockUntil = Date.now() + 3e5; }
function react(before) {
  for (const k in unsent) if (k !== 'room' && !S.chats.some(c => c.id === k)) delete unsent[k];
  if (!prepared) prepared = prepare();
  const fresh = S.chats.find(c => c.ends_at && !c.over && before && !before.chats.some(b => b.id === c.id));
  if (['load', 'offline', 'join', 'removed', 'welcome', 'signin', 'signup', 'forgot', 'reset'].includes(view)) {
    go(S.me.live_until ? 'near' : 'mood'); if (toChats) { offer = 0; return news(); }
    if (Date.now() - offer < 3e5 && bio && !Lock.on(S.me.id)) offerLock();
    offer = 0; return;
  }
  if (toChats && !document.hidden && !saving && !$('#idc') && news()) return;
  // Nothing moves while "Leave Halo?" is open. The chat opens if they stay.
  if (fresh && $('#bye')) held = fresh.id;
  else if (fresh && view !== 'chat') { openChat(fresh.id); toast(fresh.other.alias + ' is here. Say hello.'); return; }
  if (fresh) toast(fresh.other.alias + ' started a chat with you.');
  if (view === 'chat' || view === 'over') {
    const c = chat();
    if (!c) { go('chats'); if (!busy) toast('That chat has closed.'); return; }
    if (view === 'chat' && c.over) { go('over'); return; }
    if (view === 'over' && !c.over) { openChat(c.id); return; }
    if (view === 'chat') { chatHead(); if (c.last_id > lastId) pull().catch(() => {}); }
  } else if (view === 'room') {
    if (!S.me.live_until) { go('mood'); toast(SAY.not_live); return; }
    chatHead(); pull().catch(() => {});
  } else if ((view === 'near' || (view === 'map' && mapMode === 'find')) && !S.me.live_until) { go('mood'); toast(SAY.not_live); return; }
  else if (view === 'mood' && S.me.live_until) { go('near'); return; }
  else if (['near', 'chats', 'map', 'mood'].includes(view) && drawn !== key()) draw();
  if (before) for (const c of S.chats) { const b = before.chats.find(x => x.id === c.id); if (b && b.over && !c.ends_at) toast(nameOf(c.other) + ' said yes too. You can keep talking.'); }
  const o = before && before.outgoing.filter(w => !S.outgoing.some(x => x.wave === w.wave) && Date.parse(w.until) <= now() + 1500 && !S.chats.some(c => c.other.id === w.to && !c.over))[0];
  if (o) toast(`Your wave to ${o.alias} faded.`);
  if ($('#ws') && !S.outgoing.some(w => w.to === $('#ws').dataset.to)) close();
  tabs(); bar();
}
function oops(e) { if (e.code === 'signed_out') return; if (['no_chat', 'chat_over', 'not_live', 'not_member', 'they_asked', 'no_request'].includes(e.code)) sync().catch(() => {}); toast(say(e)); }
const wait = () => sentTo === resetTo ? Math.ceil((sentAt + 60000 - Date.now()) / 1000) : 0;
const sentLine = () => (sentTo === resetTo ? `If <b>${esc(resetTo)}</b> has a Halo account, we've sent it a code.` : `Type the newest code sent to <b>${esc(resetTo)}</b>.`) + ' Check your spam folder too. If nothing arrives in a few minutes, try again in an hour.';
const sendCode = async () => { const to = resetTo; await Server.sendReset(to); sentTo = to; sentAt = Date.now(); };
const checkOld = p => Server.checkPassword(p).catch(e => { throw e.code === 'invalid_credentials' ? { text: 'That isn\'t your current password. If an earlier change was cut off, try the new one.' } : e; });
function tick() {
  const g = $('#again'); if (g) { const n = wait(); g.disabled = n > 0; g.textContent = n > 0 ? `Send a new code in ${n}s` : 'Send a new code'; }
  if (!S || !S.member) return;
  const t = $('#tm');
  if (view === 'near' && t) { t.textContent = clock(S.me.live_until); if (Date.parse(S.me.live_until) <= now()) sync().catch(() => {}); }
  if (view === 'room' && t) t.textContent = plural(1 + S.room, 'person here', 'people here');
  if (view === 'chat' && t) { const c = chat(); if (c) { t.textContent = c.ends_at ? clock(c.ends_at) + ' left' : 'No time limit'; if (c.ends_at && Date.parse(c.ends_at) <= now()) sync().catch(() => {}); } }
  if (S.incoming.some(w => Date.parse(w.until) <= now())) bar();
  const w = $('#wt'); if (w) { const o = S.outgoing.find(x => x.to === $('#ws').dataset.to); w.textContent = o ? clock(o.until) : '0:00'; }
}
let lastSync = 0;
setInterval(() => {
  tick();
  if (!Server.signedIn || document.hidden || view === 'nowhere') return;
  const gap = Server.connected ? 20000 : ['chat', 'room', 'near'].includes(view) ? 3000 : 8000;
  if (Date.now() - lastSync > gap) { lastSync = Date.now(); sync().catch(() => {}); }
}, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) away = Date.now(); else if (away && Date.now() - away > 3e5 && S && S.member && Lock.on(S.me.id) && !$('#idc')) { A.lock(); A.unlock(); }
  if (!document.hidden && Server.signedIn) { lastSync = Date.now(); sync().catch(() => {}); if (view === 'chat') hush(); } });
addEventListener('online', () => Server.signedIn && sync().catch(() => {}));
addEventListener('resize', () => { if (view === 'map') drawMap(); const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; });
Server.onPing = () => { lastSync = Date.now(); sync().catch(() => {}); };
Server.onOut = () => { notifyOff(); subKnown = false; held = null; for (const k in unsent) delete unsent[k]; S = null; busy = false; locked = false; offer = 0; Lock.off(); idv = null; form = {}; prepared = null; for (const k in PICS) delete PICS[k]; chatId = null; msgs = []; pending = []; close(); view = 'welcome'; draw(); };

// ---------- Taps
// Runs one server action at a time, then refreshes.
async function act(name, args, done) {
  if (busy) return; busy = true;
  try { const r = await Server.call(name, args); await (running || null); await sync(); if (done) done(r); }
  catch (e) { oops(e); } finally { busy = false; }
}
const PLACE = () => new Promise(r => { if (!navigator.geolocation) return r(null); navigator.geolocation.getCurrentPosition(p => r(p.coords), () => r(null), { maximumAge: 6e5, timeout: 10000 }); });
const save = (same = S.me.same_only) => ({ p_interests: $('#m-int').value, p_first: S.me.checked ? S.me.first : $('#m-first').value, p_full: S.me.checked ? S.me.full : $('#m-full').value, p_same_only: same });
const A = {
  go, close: dismiss,
  retry: () => start(),
  pick(id, v) { $('#' + id).value = v; document.querySelectorAll(`[data-a^="pick:${id}:"]`).forEach(b => { const on = b.dataset.a.endsWith(':' + v); b.setAttribute('aria-checked', on); b.setAttribute('aria-pressed', on); }); },
  mood(k) { newMood = k; draw(); }, mins(n) { mins = +n; draw(); },
  async bell() { if (busy) return; if (notified()) { await notifyOff(); await sync().catch(() => {}); bells(); toast('Notifications are off.'); } else await notifyOn(); },
  nonudge() { try { localStorage.setItem(NUDGE, 'no'); } catch {} bubbles(); },
  nohelp: () => sheet(`<h2>${CAN ? 'Notifications are blocked' : 'One step first'}</h2>${CAN ? '<p>Your phone is blocking notifications for Halo. Turn them on in your phone\'s settings, under Halo or your browser, then try again.</p>' : IOS && !HOMED ? '<p>iPhones allow notifications only for apps on the Home Screen.</p><p>In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. Open Halo from its new icon, sign in again, and switch this on there.</p><p class="s">Needs iOS 16.4 or later.</p>' : '<p>This browser doesn\'t support notifications. On Android, try Chrome. On iPhone, update to iOS 16.4 or later.</p>'}${btn('close', 'OK')}`),
  all() { picked.clear(); if (view === 'near') draw(); else go('near'); },
  find() { mapMode = 'find'; region = picked.size ? UaeMap.AREA[[...picked][0]].region : region || (myArea ? UaeMap.AREA[myArea].region : ''); go('map'); },
  pin() { mapMode = 'pin'; pinned = myArea; region = myArea ? UaeMap.AREA[myArea].region : ''; const n = $('#l-note'); draft = n ? n.value : ''; go('map'); },
  part(r) { region = r; draw(); },
  area(id) { if (mapMode === 'pin') pinned = id; else if (!picked.delete(id)) picked.add(id); draw(); },
  usepin() { myArea = pinned; try { localStorage.setItem('halo-area', myArea); } catch {} go('mood'); },
  nopin() { myArea = ''; try { localStorage.removeItem('halo-area'); } catch {} go('mood'); },
  async locate() {
    const at = await PLACE(); if (view !== 'map') return;
    const a = at && UaeMap.nearest(at.latitude, at.longitude);
    if (!a) return toast(at ? 'You don\'t seem to be near any area on this map. Pick one yourself.' : 'Your phone didn\'t share a location. Pick an area yourself.');
    pinned = a.id; region = a.region; draw();
  },
  async bio() {
    if (Lock.on(S.me.id)) { Lock.off(); draw(); return toast('Fingerprint or face unlock is off.'); }
    if (Date.now() > lockUntil) return go('addlock');
    close(); try { await Lock.enable(S.me.id, S.me.alias); toast('Done. Next time, unlock with your fingerprint or face.'); } catch { toast('That didn\'t work. You can turn it on later, under You.'); } draw();
  },
  lock() { close(); locked = true; view = 'locked'; S = null; chatId = null; msgs = []; pending = []; Server.live(false); $('#bar').innerHTML = ''; $('#bar').dataset.id = ''; draw(); },
  async unlock() {
    if (busy) return; busy = true; let yes = false; try { yes = await Lock.ask(); } catch {} finally { busy = false; }
    if (!locked) return; if (!yes) return toast('Not recognised. Try again, or use your password.'); locked = false; begin();
  },
  asksignout: () => sheet(`<h2>Sign out of this phone?</h2><p>You'll need your email and password to get back in. To keep others out, locking is enough.</p>${btn('lock', 'Lock instead')}${btn('signout', 'Sign out', 'alt')}${btn('close', 'Cancel', 'alt')}`),
  async idcheck() {
    for (const k of ['j-alias', 'j-int']) if ($('#' + k)) form[k] = $('#' + k).value; if ($('#j-adult')) form.adult = $('#j-adult').checked;
    if (idv && S.member) return A.saveid();
    const got = await IdCheck.run(); if (!got || !S) return;
    if (!S.member) { idv = got; draw(); for (const k of ['j-alias', 'j-int']) if (form[k]) $('#' + k).value = form[k]; $('#j-adult').checked = !!form.adult; return; }
    idv = got; A.saveid();
  },
  async saveid() {
    const d = idv; if (!d) return; close();
    try { await Server.call('id_checked', { p_gender: d.gender, p_age: d.age, p_first: d.first, p_full: d.full }); }
    catch (e) { if (e.code !== 'already_checked') return sheet(`<h2>Your ID passed, but it wasn't saved</h2><p>${esc(say(e))} You don't need to scan again.</p>${btn('saveid', 'Save again')}${btn('close', 'Later', 'alt')}`); }
    idv = null; await sync().catch(() => {}); draw(); toast(S && S.me.host ? 'Your ID is checked. Everyone else will now need to do it too.' : 'Your ID is checked.');
  },
  async needid() { try { await Server.call('host_need_id', { p_on: !H.need_id }); await sync(); await A.host(); toast(H.need_id ? 'The ID check is required.' : 'The ID check is optional.'); } catch (e) { oops(e); } },
  dark: () => act('go_dark', {}, () => toast('Your light is off. Nobody can see you.')),
  peek(id) {
    const p = S.live.find(x => x.id === id); if (!p) return; const out = S.outgoing.find(w => w.to === id);
    sheet(`<div class="big">${pane(1)}</div><h2>${esc(p.alias)}</h2><p>${esc(p.gender)}, ${esc(p.age)}${areaName(p.area) ? '<br>' + esc(areaName(p.area)) : ''}</p>${seal(p)}${p.away ? '<p class="s">Not in Halo right now. They\'ll get a notification if you wave.</p>' : ''}${p.note ? `<p style="font-size:19px">“${esc(clean(p.note))}”</p>` : ''}<p class="s">${p.mood === S.me.mood ? 'Same mood as you: ' : 'Mood: '}${MOOD[p.mood]}. ${p.checked ? 'Their gender and age range were read from an ID on their phone. Stay careful with what you share.' : 'Their details haven\'t been checked.'}</p>${out ? btn('waiting:' + id, 'Waiting for an answer') : btn('wave:' + id, 'Wave at ' + esc(p.alias))}${btn('close', 'Not now', 'alt')}`);
  },
  wave: id => act('wave', { p_to: id }, () => { if (S.outgoing.some(w => w.to === id)) A.waiting(id); }),
  waiting(id) { const w = S.outgoing.find(x => x.to === id); if (!w) return close(); sheet(`<div id="ws" data-to="${esc(id)}" class="big">${pane(1)}</div><h2>Waving at ${esc(w.alias)}</h2><p>The chat opens if they wave back.${notified() ? ' You can lock your phone, and we\'ll tell you.' : ''} If not, your wave fades in <b id="wt"></b>.</p>${btn('close', 'Keep looking around')}${btn('unwave:' + esc(w.wave), 'Cancel wave', 'alt')}`); tick(); },
  unwave: id => act('cancel_wave', { p_wave: id }, close),
  answer: (id, y) => act('answer_wave', { p_wave: id, p_yes: y === '1' }, c => { S.incoming = S.incoming.filter(w => w.wave !== id); bar(); tabs(); if (c) openChat(c); }),
  room() { go('room'); msgs = []; lastId = 0; pending = []; bubbles(); pull().catch(oops); },
  chat: openChat,
  open: i => send(OPEN[i]),
  leave() {
    if (view === 'room') return go('near');
    const c = chat(); if (!c || !c.ends_at) return go(from);
    sheet(`<h2>Leave this chat?</h2><p>You can step out and come back while there's time left, or end it for both of you.</p>${btn('go:' + from, 'Step out')}${btn('end', 'End the chat', 'alt')}${btn('close', 'Stay', 'alt')}`);
  },
  end() { const id = chatId; close(); act('leave_chat', { p_chat: id }, () => { if (view === 'chat' || view === 'over') go('chats'); }); },
  more() {
    const c = chat(), n = esc(nameOf(c.other));
    sheet(`<h2>Safety options</h2><p>Blocking hides you from each other for good and deletes this chat. They aren't told.</p>${['Asked for money', 'Harassment or threats', 'Not who they say they are', 'Something else'].map(r => btn('block:' + r, 'Report: ' + r, 'alt')).join('')}<p class="s">A report sends the last 20 messages from your phone to your host. Otherwise, your host can't read this chat.</p>${btn('block:', 'Just block ' + n, 'alt')}${!c.ends_at ? btn('end', 'Leave and delete this chat', 'alt') : ''}${c.other.pub ? btn('code', 'Compare security codes', 'alt') : ''}${btn('support', 'I need more support', 'alt')}${btn('close', 'Back')}`);
  },
  async code() { const c = chat(); sheet(`<h2>Security code</h2><p>Compare this with ${esc(nameOf(c.other))}, in person or on a call. If both phones show the same numbers, nobody is in between.</p><p class="code" style="font-size:22px">${await Secret.code(Secret.pub, c.other.pub)}</p>${btn('close', 'Done')}`); },
  async block(r) { const id = chatId; close(); let recent = []; if (r) try { recent = (await readable(await Server.call('chat_messages', { p_chat: id, p_after: 0 }), id)).filter(m => m.kind === 'text').slice(-20).map(m => ({ them: !m.mine, body: m.body })); } catch (e) { return oops(e); }
    act('block_person', { p_chat: id, p_reason: r || null, p_recent: recent }, () => { go('chats'); toast(r ? 'Blocked, and reported to your host.' : 'Blocked.'); }); },
  reveal() {
    const c = chat(); if (!c) return close(); const o = c.other, n = esc(nameOf(o)), mine = [S.me.interests, S.me.first, S.me.photo_v ? 'Your photo' : 'No photo added yet', S.me.full], theirs = [o.interests, o.first, 'Now visible', o.full];
    const act = i => i < c.level ? '<span class="tag">Shared</span>' : i > c.level ? '<span class="s">Later</span>' : c.my_offer > c.level ? '<span class="s">Waiting for them</span>' : i === 2 && !S.me.photo_v ? btn('go:you', 'Add photo') : btn('offer', c.their_offer > c.level ? 'Share too' : 'Offer');
    sheet(`<div class="big" id="rs" style="width:120px">${pane(1, c.level, pic(o))}</div><h2>Raise the blind together</h2><p>Each detail shows only when you both agree. Once shared, it can't be taken back. Halo can't fully block screenshots, so share only what you're comfortable with.</p><p class="s">${o.checked ? n + '\'s name, gender and age range were read from an ID on their phone.' : 'Nobody has checked ' + n + '\'s details.'}</p><div class="list">${STEP.map((s, i) => `<div class="step"><div class="g"><b>${s}</b><br><span class="s">${i < c.level ? 'Theirs: ' + esc(theirs[i]) : 'You\'d share: ' + esc(mine[i])}</span></div>${act(i)}</div>`).join('')}</div>${btn('close', 'Back to chat', 'alt')}`);
  },
  offer: () => act('offer_reveal', { p_chat: chatId }, () => { if ($('#rs')) A.reveal(); }),
  friend() {
    const c = chat(), n = esc(nameOf(c.other));
    if (c.friends) return sheet(`<h2>You and ${n} are friends</h2><p>${n} stays in your Chats, with no time limit.</p>${btn('close', 'Back to chat')}${btn('unfriend', 'Remove friend', 'alt')}`);
    if (c.level < 4) return sheet(`<div class="big" style="width:120px">${pane(1, c.level, pic(c.other))}</div><h2>You can't add ${n} yet</h2><p>Friends need to know who each other are. You've both shared ${c.level} of 4 details. Still hidden: <b>${STEP.slice(c.level).join(', ').toLowerCase()}</b>.</p>${btn('reveal', 'Go to reveal')}${btn('close', 'Not now', 'alt')}`);
    if (c.asked_me) return sheet(`<h2>${wants(c)}</h2><p>Friends stay in your Chats with no time limit.</p>${yesno()}`);
    if (c.asked) return toast('Waiting for them to accept.');
    sheet(`<h2>Send ${n} a friend request?</h2><p>Friends stay in your Chats with no time limit. You become friends only if they accept.</p>${btn('befriendask', 'Send request')}${btn('close', 'Cancel', 'alt')}`);
  },
  befriendask() { if (busy) return; const id = chatId; close(); act('add_friend', { p_chat: id }); },
  befriend(y) { if (busy) return; const id = chatId; close(); act('answer_friend', { p_chat: id, p_yes: y === '1' }, () => { if (y !== '1') toast('They won\'t be told.'); }); },
  unfriend: () => act('remove_friend', { p_chat: chatId }, close),
  keep(y) { const id = chatId; act('keep_talking', { p_chat: id, p_yes: y === '1' }, () => { const c = S.chats.find(x => x.id === id); if (c && !c.over) return openChat(id); go('near'); toast(y === '1' ? 'If they say yes too, they\'ll appear in Chats.' : 'Done. They won\'t be told.'); }); },
  same() { if (S.me.gender === 'Other') return toast('This filter works only for the Woman and Man options.'); act('update_me', save(!S.me.same_only), draw); },
  theme(t) { theme = t; try { localStorage.setItem('halo-theme', t); } catch {} paint(); document.querySelectorAll('[data-a^="theme:"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.a === 'theme:' + t)); },
  support: () => sheet(`<h2>You deserve more than a chat</h2><p>People on Halo are good company, but they aren't counsellors. A trained listener can help with the heavier things.</p><p><a href="https://findahelpline.com" target="_blank" rel="noopener" style="color:inherit;font-weight:700">findahelpline.com</a> lists free, confidential lines by country.</p><p><b>If you're in danger now, call your local emergency number.</b></p>${btn('close', 'Close')}`),
  havecode() { const e = $('#a-email'); if (busy || !e.reportValidity()) return; resetTo = e.value.trim(); go('reset'); },
  async again() {
    if (busy || wait() > 0) return; busy = true;
    try { await sendCode(); if ($('#sent')) $('#sent').innerHTML = sentLine(); tick(); toast('If that address has an account, a new code is on its way.'); } catch (e) { oops(e); } finally { busy = false; }
  },
  // A fingerprint or face is enough, which also helps someone who forgot the password on a phone that's still signed in.
  async changepass() {
    if (busy) return; let yes = false;
    if (Lock.on(S.me.id) && await Secret.movable()) { busy = true; try { yes = await Lock.ask(); } catch {} finally { busy = false; } if (!yes) return toast('Not recognised. Try again.'); }
    if (!S || view !== 'you') return; proven = yes; go('password');
  },
  signout: async () => { Lock.cancel(); await notifyOff(); Server.signOut(); },
  askdelete: () => sheet(`<h2>Delete your account?</h2><p>This erases your details, photo, chats and friends straight away. It can't be undone.</p><p class="s">If someone has reported you, the host keeps that report and your alias.</p>${btn('delete', 'Delete my account')}${btn('close', 'Keep it', 'alt')}`),
  leavehalo() { window.close(); setTimeout(() => { if ($('#bye')) toast('Press back once more to leave.'); }, 400); },
  async delete() { try { const x = sub; await Server.call('delete_me'); sub = null; if (x) x.unsubscribe().catch(() => {}); Server.forget(); toast('Your account is deleted.'); } catch (e) { oops(e); } },
  async host() { try { H = await Server.call('host_view'); view = 'host'; draw(); } catch (e) { oops(e); } },
  askremove: (id, n) => sheet(`<h2>Remove ${esc(n)}?</h2><p>They lose access straight away, and their chats are deleted.</p>${btn('remove:' + esc(id), 'Remove ' + esc(n))}${btn('close', 'Cancel', 'alt')}`),
  async remove(id) { try { await Server.call('host_remove', { p_id: id }); close(); await A.host(); } catch (e) { oops(e); } },
  async closereport(id) { try { await Server.call('host_close_report', { p_id: +id }); await A.host(); } catch (e) { oops(e); } }
};
const F = {
  signup: async () => { await Server.signUp($('#a-email').value.trim(), $('#a-pass').value); offer = Date.now(); await sync(); },
  signin: async () => { await Server.signIn($('#a-email').value.trim(), $('#a-pass').value); offer = Date.now(); await sync(); },
  async forgot() {
    resetTo = $('#a-email').value.trim();
    // Going back and forth doesn't send a second email straight away.
    if (wait() <= 0) await sendCode();
    if (view === 'forgot') go('reset');
  },
  async reset() {
    const code = $('#r-code').value.replace(/\s/g, ''); if (!/^\d{6,10}$/.test(code)) throw { text: 'Type the code from the email, numbers only.' };
    await Server.resetPassword(resetTo, code, $('#r-pass').value); sentAt = 0; offer = Date.now(); await sync(); toast('Your new password is saved.');
  },
  async password() {
    const old = $('#p-old') ? $('#p-old').value : '', fresh = $('#p-new').value; let already = false;
    if (!proven) {
      // If an earlier try got through without an answer, the new password is already the current one.
      try { await checkOld(old); } catch (e) { if (!e.text) throw e; try { await Server.checkPassword(fresh); already = true; } catch (x) { throw x.code === 'invalid_credentials' ? e : x; } }
      if (old === fresh) throw { code: 'same_password' };
    }
    await Server.changePassword(fresh, already ? fresh : old, already); if (view === 'password') go('you');
    toast('Your password is changed.');
  },
  async addlock() { await checkOld($('#p-old').value); if (view === 'addlock') { go('you'); offerLock(); } },
  async join() {
    const d = idv || { gender: ($('#j-gender') || {}).value, age: ($('#j-age') || {}).value, first: ($('#j-first') || {}).value, full: ($('#j-full') || {}).value };
    if (!idv && S.need_id) throw { text: 'Scan your ID first.' };
    if (!d.gender) throw { text: 'Choose a gender option.' };
    if (!$('#j-adult').checked) throw { text: 'Halo is for people 18 and over. Tick the box to confirm.' };
    await Server.call('join_halo', { p_code: invite(), p_alias: $('#j-alias').value, p_gender: d.gender, p_age: d.age, p_interests: $('#j-int').value, p_first: d.first, p_full: d.full, p_adult: true, p_checked: !!idv });
    idv = null; form = {};
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    await sync();
  },
  async live() {
    if (!newMood) return;
    await Server.call('go_live', { p_mood: newMood, p_minutes: mins, p_note: $('#l-note').value, p_area: myArea || null });
    draft = ''; picked.clear(); await (running || null); await sync();
  },
  async me() { await Server.call('update_me', save()); await sync(); draw(); toast('Saved.'); }
};
// Nothing else can be tapped while a password is being saved.
function freeze(on) { saving = on; $('#view').inert = $('#tabs').inert = on || !$('#sheet').hidden; $('#view').classList.toggle('saving', on); }
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.dataset.f;
  if (f === 'send') { const i = $('#msg'), t = i.value; i.value = ''; delete unsent[spot()]; i.focus(); send(t); return; }
  const b = e.target.querySelector('button.btn:not([type=button])'), err = $('#err'); if (busy) return; busy = true; if (b) b.disabled = true; if (['reset', 'password', 'addlock'].includes(f)) freeze(true); if (err) err.textContent = '';
  try { await F[f](); } catch (x) { const el = $('#err'); if (el) { el.textContent = x.text || say(x); el.scrollIntoView({ block: 'center' }); } } finally { busy = false; if (b) b.disabled = false; if (saving) freeze(false); }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'm-photo' || !e.target.files[0]) return;
  const u = URL.createObjectURL(e.target.files[0]);
  try {
    // Redrawing the picture also strips hidden data such as where it was taken.
    const im = new Image(); im.src = u; await im.decode(); const c = document.createElement('canvas'); c.width = c.height = 480; const s = Math.min(im.naturalWidth, im.naturalHeight), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 480, 480); x.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, 480, 480);
    let q = .82, d; do { d = c.toDataURL('image/jpeg', q); q -= .15; } while (d.length > 190000 && q > .2);
    act('set_photo', { p_photo: d }, () => { PICS[S.me.photo_v] = d; const e = $('#pho'); if (e) e.outerHTML = `<img class="pho" id="pho" src="${d}" alt="Your photo">`; toast('Photo saved.'); });
  } catch { toast('That picture couldn\'t be opened. Try another.'); } finally { URL.revokeObjectURL(u); }
});
document.addEventListener('click', e => { if (e.target.id === 'sheet') return dismiss(); const m = e.target.closest('#map'); if (m && m.pick) { const b = m.getBoundingClientRect(), p = m.pick(e.clientX - b.left, e.clientY - b.top); if (p.region) A.part(p.region); else if (p.area) A.area(p.area); return; } const b = e.target.closest('[data-a]'); if (!b || b.disabled || saving) return; const [a, ...x] = b.dataset.a.split(':'); A[a](...x); });
// After the tap itself has been handled.
for (const k of ['click', 'submit']) document.addEventListener(k, e => { if (e.isTrusted) { tapped = true; settle(); } });
document.addEventListener('keydown', e => {
  if ($('#sheet').hidden) return; if (e.key === 'Escape') return dismiss(); if (e.key !== 'Tab') return;
  const f = [...document.querySelectorAll('.sh button:not(:disabled),.sh a')], d = document.activeElement;
  if (e.shiftKey ? d === f[0] || d === $('.sh') : d === f[f.length - 1]) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
});
// ---------- Making copies harder, for everyone except the host. A web page can't block screenshots, so each one carries the viewer's alias.
const guarded = () => !!(S && S.member && !S.me.host);
function guard() {
  const on = guarded(), w = $('#wm'); document.body.classList.toggle('guard', on);
  w.hidden = !(on && (['chat', 'room', 'over', 'chats'].includes(view) || $('.sh .big')));
  if (w.hidden) return; const d = new Date(now()), t = S.me.alias + ' ' + d.toLocaleDateString('en-GB') + ' ' + d.toTimeString().slice(0, 5); if (w.dataset.t === t) return; w.dataset.t = t;
  w.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="250" height="130"><text x="125" y="70" text-anchor="middle" transform="rotate(-20 125 65)" font-family="sans-serif" font-size="14" font-weight="700" fill="#7a72a0">${esc(t)}</text></svg>`).replace(/'/g, '%27')}")`;
}
const veil = on => { $('#veil').hidden = !(on && guarded() && !$('#idc')); };
addEventListener('blur', () => veil(true)); addEventListener('focus', () => veil(false)); addEventListener('pagehide', () => veil(true)); addEventListener('pageshow', () => veil(false));
document.addEventListener('visibilitychange', () => veil(document.hidden)); addEventListener('pointerdown', () => veil(false), true);
for (const k of ['copy', 'cut', 'contextmenu', 'dragstart']) document.addEventListener(k, e => { if (guarded() && !(e.target.closest && e.target.closest('input,select,textarea'))) e.preventDefault(); });
addEventListener('keyup', e => { if (e.key === 'PrintScreen' && guarded()) { navigator.clipboard && navigator.clipboard.writeText('').catch(() => {}); toast('Please don\'t screenshot people\'s chats.'); } });
setInterval(() => { if (guarded() && !$('#wm').hidden) guard(); }, 20000);

async function start() {
  if (!Server.ready) { view = 'nowhere'; return draw(); }
  if (!Server.signedIn) { Lock.can().then(x => { bio = x; }); view = invite() ? 'signup' : 'welcome'; return draw(); }
  bio = await Lock.can();
  if (Lock.on(Server.id)) { locked = true; view = 'locked'; draw(); return A.unlock(); }
  return begin();
}
async function begin() {
  view = 'load'; draw();
  if (!await Secret.load(Server.id)) { await notifyOff(); Server.signOut(); view = 'signin'; draw(); toast('Sign in once more to turn on encrypted chats.'); return; }
  try { await sync(); } catch (e) { if (Server.signedIn) { view = 'offline'; draw(); } }
}
start();
