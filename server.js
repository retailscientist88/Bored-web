'use strict';
// Talks to Halo's server (Supabase): sign-in, function calls, and the live "something changed" signal.
window.Server = (() => {
  const { url, key } = window.HALO, KEY = 'halo-session';
  let session = null, refreshing = null, ws = null, ref = 0, beat, retry, tries = 0, wanted = false, joined = false;
  let onPing = () => {}, onOut = () => {};
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const store = s => { session = s; try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch {} };
  session = read();

  class Fail extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

  const post = (path, body, token) => request('POST', path, body || {}, token);
  async function request(method, path, body, token) {
    let res;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
    try {
      res = await fetch(url + path, { method, signal: stop.signal, headers: { apikey: key, 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || key) }, body: body && JSON.stringify(body) });
    } catch { throw new Fail('offline', 0); } finally { clearTimeout(timer); }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (!res.ok) throw new Fail((data && (data.error_code || data.message || data.msg)) || 'server', res.status);
    return data;
  }
  const keep = d => store({ access: d.access_token, refresh: d.refresh_token, until: Date.now() + (d.expires_in - 60) * 1000, id: d.user.id });

  async function refresh() {
    if (refreshing) return refreshing;
    const run = async () => {
      // Another tab may have refreshed already.
      const saved = read();
      if (saved && saved.refresh !== session.refresh && saved.until > Date.now()) { session = saved; return; }
      try { keep(await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh })); }
      catch (e) { if (e.status >= 400 && e.status < 500 && e.status !== 429) { out(); throw new Fail('signed_out', 401); } throw e; }
    };
    refreshing = (navigator.locks ? navigator.locks.request('halo-refresh', run) : run()).finally(() => { refreshing = null; });
    return refreshing;
  }
  // Signing in also opens the chat keys. Without them nothing could be read, so it's both or neither.
  // Until the keys are open this doesn't count as signed in, so nothing else starts early.
  let entering = false;
  async function enter(d, password) { entering = true; try { keep(d); await Secret.unlock(session.id, password, call); } catch (e) { store(null); throw e; } finally { entering = false; } }
  function out() { store(null); Secret.forget(); live(false); onOut(); }

  const call = (name, args) => asMe('POST', '/rest/v1/rpc/' + name, args || {});
  async function asMe(method, path, body) {
    if (!session) throw new Fail('signed_out', 401);
    if (session.until < Date.now()) await refresh();
    try { return await request(method, path, body, session.access); }
    catch (e) {
      if (e.status !== 401 && e.code !== 'bad_jwt') throw e;
      await refresh();
      return request(method, path, body, session.access);
    }
  }

  // ---- Passwords
  const end = token => post('/auth/v1/logout?scope=local', {}, token).catch(() => {});
  // Only problems that say nothing about the account are passed on. The rest happen only for real accounts, so they would give one away.
  async function sendReset(email) {
    try { await post('/auth/v1/recover', { email }); } catch (e) { if (['offline', 'validation_failed', 'email_address_invalid'].includes(e.code)) throw e; }
  }
  // A code works once. Once it's accepted, the session it gave is held here, so a refused password or a lost connection doesn't need a new code.
  let held = null;
  function dropReset() { const h = held; held = null; if (h) end(h.d.access_token); }
  async function resetPassword(email, code, password) {
    if (held && held.email !== email) dropReset();
    if (!held) held = { email, d: await post('/auth/v1/verify', { type: 'recovery', email, token: code }) };
    const { d } = held;
    try { await request('PUT', '/auth/v1/user', { password }, d.access_token); }
    catch (e) {
      // The held session ran out, so they do need a new code.
      if (e.status === 401 || e.status === 403) { held = null; throw new Fail('otp_expired', 403); }
      // They remembered it after all, or an earlier try got through.
      if (e.code !== 'same_password') throw e;
    }
    await enter(d, password); held = null;
  }
  // Checks the password without touching the session in use.
  async function checkPassword(password) {
    const { email } = await asMe('GET', '/auth/v1/user');
    end((await post('/auth/v1/token?grant_type=password', { email, password })).access_token);
  }
  // "already" means the account is known to use this password, because an earlier try got through without an answer.
  async function changePassword(password, current, already) {
    const r = await Secret.relock(session.id, password, call, current);
    try { await asMe('PUT', '/auth/v1/user', { password }); }
    catch (e) {
      // No clear answer: it may have changed or not, so every lock stays.
      if (!e.status || e.status >= 500) throw new Fail('no_answer', e.status);
      if (e.code !== 'same_password' || !(already || r.unfinished)) { await Secret.finish(r, false, call); throw e; }
    }
    await Secret.finish(r, true, call);
  }

  // ---- Live signal: one private channel per person. Messages carry no content; the app then asks the server what changed.
  function live(on) {
    wanted = on;
    if (!on) { clearTimeout(retry); close(); return; }
    if (!ws) open();
  }
  function close() { clearInterval(beat); joined = false; const w = ws; ws = null; if (w) { w.onclose = null; w.close(); } }
  async function open() {
    clearTimeout(retry);
    if (!session || !wanted) return;
    try { if (session.until < Date.now()) await refresh(); } catch { return again(); }
    if (!session || !wanted || ws) return;
    const w = ws = new WebSocket(url.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(key) + '&vsn=1.0.0');
    const topic = 'realtime:user:' + session.id, send = (t, event, payload) => w.readyState === 1 && w.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref), join_ref: '1' }));
    let token = session.access, answered = true;
    w.onopen = () => {
      send(topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '', enabled: false }, postgres_changes: [], private: true }, access_token: token });
      beat = setInterval(() => {
        if (!answered) { w.close(); return; }
        answered = false;
        send('phoenix', 'heartbeat', {});
        if (session && session.access !== token) { token = session.access; send(topic, 'access_token', { access_token: token }); }
      }, 25000);
    };
    w.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.topic === 'phoenix') { answered = true; return; }
      if (m.topic !== topic) return;
      if (m.event === 'phx_reply') { if (m.payload.status === 'ok') { if (!joined) { joined = true; tries = 0; onPing(); } } else if (!joined) w.close(); }
      else if (m.event === 'broadcast') onPing();
      else if (m.event === 'phx_error' || m.event === 'phx_close') w.close();
    };
    w.onclose = () => { clearInterval(beat); joined = false; if (ws === w) ws = null; again(); };
  }
  function again() { if (wanted) { clearTimeout(retry); retry = setTimeout(open, Math.min(30000, 1000 * 2 ** tries++)); } }

  return {
    ready: !!(url && key), call, live,
    get signedIn() { return !!session && !entering; }, get id() { return session && session.id; }, get connected() { return joined; },
    set onPing(f) { onPing = f; }, set onOut(f) { onOut = f; },
    async signUp(email, password) { const d = await post('/auth/v1/signup', { email, password }); if (!d.access_token) throw new Fail('confirm_on', 400); await enter(d, password); },
    async signIn(email, password) { await enter(await post('/auth/v1/token?grant_type=password', { email, password }), password); },
    sendReset, resetPassword, dropReset, checkPassword, changePassword,
    async signOut() { const t = session && session.access; if (t) end(t); dropReset(); out(); },
    forget: out
  };
})();
