'use strict';
// End-to-end encryption for one-to-one chats. Messages are locked on the sender's phone and opened on the other person's.
// Each person has a P-256 key pair. The private key is stored on the server only after being locked with their password.
window.Secret = (() => {
  const C = crypto.subtle, EC = { name: 'ECDH', namedCurve: 'P-256' }, text = new TextEncoder(), ROUNDS = 600000;
  const b64 = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const un = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let mine = null; const shared = {};
  // The private key stays in the browser's own key store on this phone. Halo's code can copy it out, but does so only to lock it again with a new password.
  // Keys saved by older versions can't be copied out.
  const store = (mode, f) => new Promise((ok, no) => {
    const o = indexedDB.open('halo-keys', 1); o.onupgradeneeded = () => o.result.createObjectStore('k'); o.onerror = () => no(o.error);
    o.onsuccess = () => { const t = o.result.transaction('k', mode), r = f(t.objectStore('k')); t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; };
  });
  async function lockKey(password, salt) {
    const raw = await C.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveKey']);
    return C.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const clear = () => { mine = null; for (const k in shared) delete shared[k]; };
  // The old key is swapped in one go, so nothing running meanwhile finds it missing.
  async function keep(id, pub, raw) { const key = await C.importKey('pkcs8', raw, EC, true, ['deriveBits']); clear(); mine = { id, pub, key }; await store('readwrite', s => s.put(mine, 'me')); }
  async function lockUp(id, raw, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    return [salt, iv, await C.encrypt({ name: 'AES-GCM', iv, additionalData: text.encode(id) }, await lockKey(password, salt), raw)].map(b64).join('.');
  }
  // The server's box holds one or more locks on the same key, newest first, each as salt.iv.ct. There is more than one only while a password change is unfinished.
  const locks = box => box.match(/[^.]+\.[^.]+\.[^.]+/g) || [];
  // Gives nothing if the password is wrong. Any other trouble is an error.
  async function unpick(id, one, password) {
    const [salt, iv, ct] = one.split('.').map(un), lock = await lockKey(password, salt);
    try { return await C.decrypt({ name: 'AES-GCM', iv, additionalData: text.encode(id) }, lock, ct); } catch (e) { if (e.name !== 'OperationError') throw e; return null; }
  }
  // The private key itself, if this phone has the right one and can copy it out.
  async function copy(k, id, pub) { if (!k || k.id !== id || k.pub !== pub) return null; try { return await C.exportKey('pkcs8', k.key); } catch { return null; } }

  // Another phone may change the box between reading and saving. The server then refuses, and it's done again from a fresh read.
  async function steady(f) { for (let left = 3; ; left--) try { return await f(left); } catch (e) { if (e.code !== 'keys_changed' || !left) throw e; } }

  // Called at sign-in, the only time the password is at hand.
  async function unlock(id, password, call) {
    // Check that this browser can keep a key before touching anything on the server.
    try { await store('readwrite', s => s.put(1, 'test')); } catch { throw Object.assign(new Error('no_store'), { code: 'no_store' }); }
    return steady(left => unlockOnce(id, password, call, left));
  }
  async function unlockOnce(id, password, call, left) {
    const had = await call('my_keys');
    if (had) {
      const all = locks(had.box); let raw;
      for (const one of all) {
        raw = await unpick(id, one, password); if (!raw) continue;
        // This password is the current one, so the other locks are left over.
        if (all.length > 1) await call('set_keys', { p_pub: had.pub, p_box: one, p_was: had.box }).catch(e => { if (e.code === 'keys_changed' && left) throw e; });
        return keep(id, had.pub, raw);
      }
      // The password was changed since. If this phone still has the key, lock that one again so old messages stay readable.
      raw = await copy(await store('readonly', s => s.get('me')), id, had.pub);
      if (raw) { await call('set_keys', { p_pub: had.pub, p_box: await lockUp(id, raw, password), p_was: had.box }); return keep(id, had.pub, raw); }
    }
    const pair = await C.generateKey(EC, true, ['deriveBits']), pub = b64(await C.exportKey('raw', pair.publicKey)), raw = await C.exportKey('pkcs8', pair.privateKey);
    await call('set_keys', { p_pub: pub, p_box: await lockUp(id, raw, password), ...(had ? { p_was: had.box } : {}) });
    await keep(id, pub, raw);
  }

  // Changing the password while signed in. First the server gets a lock for the new password next to the old ones, then the password changes, then finish() tidies up.
  // So wherever it stops, the key opens with whichever password is the current one.
  const no = code => Object.assign(new Error(code), { code });
  const relock = (id, password, call, current) => steady(() => relockOnce(id, password, call, current));
  async function relockOnce(id, password, call, current) {
    const had = await call('my_keys'); if (!had || !mine || had.pub !== mine.pub) throw no('no_key');
    let raw = await copy(mine, id, had.pub), now = null, old = []; const all = locks(had.box);
    for (const one of all) {
      if (await unpick(id, one, password)) continue;
      const got = current && !now ? await unpick(id, one, current) : null; if (got) { now = one; if (!raw) await keep(id, had.pub, raw = got); }
      old.push(one);
    }
    if (!raw && current) for (const one of all) if (raw = await unpick(id, one, current)) { await keep(id, had.pub, raw); break; }
    if (!raw) throw no('no_key');
    // Any of the old locks may be the one that counts, if an earlier change got no answer or another phone is changing it too. Three locks fit.
    if (old.length > 2) { if (!now) throw no('unfinished'); old = [...new Set([old[0], now])]; }
    const one = await lockUp(id, raw, password), box = [one, ...old].join('.');
    await call('set_keys', { p_pub: had.pub, p_box: box, p_was: had.box });
    return { pub: had.pub, one, box, before: had.box, unfinished: all.length > 1 };
  }
  // Best effort. If another phone has touched the box meanwhile, its locks stay and this one goes first. That also tells the other phone to leave them all.
  async function finish(r, changed, call) {
    try { await steady(async () => {
      const had = await call('my_keys'); if (!had || had.pub !== r.pub) return;
      const all = locks(had.box), box = had.box === r.box ? changed ? r.one : r.before : changed && all[0] !== r.one ? [r.one, ...all.filter(x => x !== r.one).slice(0, 2)].join('.') : '';
      if (box) await call('set_keys', { p_pub: r.pub, p_box: box, p_was: had.box });
    }); } catch {}
  }
  const movable = async () => !!mine && !!await copy(mine, mine.id, mine.pub);

  async function load(id) { try { const k = await store('readonly', s => s.get('me')); mine = k && k.id === id ? k : null; } catch { mine = null; } return !!mine; }
  const forget = () => { clear(); return store('readwrite', s => s.clear()).catch(() => {}); };

  // One key per chat, from my private key and their public key.
  function chatKey(chat, pub) {
    return shared[chat + pub] ||= (async () => {
      const bits = await C.deriveBits({ name: 'ECDH', public: await C.importKey('raw', un(pub), EC, false, []) }, mine.key, 256);
      return C.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: text.encode(chat), info: text.encode('halo chat v1') }, await C.importKey('raw', bits, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    })();
  }
  // The chat and the sender are sealed in too, so a message can't be moved elsewhere or passed off as someone else's.
  const tag = (chat, from) => text.encode(chat + ':' + from);
  async function seal(chat, from, pub, words) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), ct = await C.encrypt({ name: 'AES-GCM', iv, additionalData: tag(chat, from) }, await chatKey(chat, pub), text.encode(words));
    const all = new Uint8Array(12 + ct.byteLength); all.set(iv); all.set(new Uint8Array(ct), 12); return 'e1:' + b64(all);
  }
  async function open(chat, from, pub, body) {
    const all = un(body.slice(3)); return new TextDecoder().decode(await C.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: tag(chat, from) }, await chatKey(chat, pub), all.slice(12)));
  }
  // A short code both people can compare to be sure nobody swapped the keys.
  async function code(a, b) { const h = new Uint8Array(await C.digest('SHA-256', text.encode([a, b].sort().join('|')))); return Array.from({ length: 6 }, (_, i) => String((h[i * 4] * 16777216 + h[i * 4 + 1] * 65536 + h[i * 4 + 2] * 256 + h[i * 4 + 3]) % 100000).padStart(5, '0')).join(' '); }
  return { unlock, relock, finish, movable, load, forget, seal, open, code, get pub() { return mine && mine.pub; } };
})();
