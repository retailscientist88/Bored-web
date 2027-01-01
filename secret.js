'use strict';
// End-to-end encryption for one-to-one chats. Messages are locked on the sender's phone and opened on the other person's.
// Each person has a P-256 key pair. The private key is stored on the server only after being locked with their password.
window.Secret = (() => {
  const C = crypto.subtle, EC = { name: 'ECDH', namedCurve: 'P-256' }, text = new TextEncoder(), ROUNDS = 600000;
  const b64 = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const un = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let mine = null; const shared = {};
  // The private key stays in the browser's own key store, in a form that even Halo's code can't copy out.
  const store = (mode, f) => new Promise((ok, no) => {
    const o = indexedDB.open('halo-keys', 1); o.onupgradeneeded = () => o.result.createObjectStore('k'); o.onerror = () => no(o.error);
    o.onsuccess = () => { const t = o.result.transaction('k', mode), r = f(t.objectStore('k')); t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; };
  });
  async function lockKey(password, salt) {
    const raw = await C.importKey('raw', text.encode(password), 'PBKDF2', false, ['deriveKey']);
    return C.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const clear = () => { mine = null; for (const k in shared) delete shared[k]; };
  async function keep(id, pub, raw) { clear(); mine = { id, pub, key: await C.importKey('pkcs8', raw, EC, false, ['deriveBits']) }; await store('readwrite', s => s.put(mine, 'me')); }

  // Called at sign-in, the only time the password is at hand.
  async function unlock(id, password, call) {
    // Check that this browser can keep a key before touching anything on the server.
    try { await store('readwrite', s => s.put(1, 'test')); } catch { throw Object.assign(new Error('no_store'), { code: 'no_store' }); }
    const had = await call('my_keys');
    if (had) {
      const [salt, iv, ct] = had.box.split('.').map(un), lock = await lockKey(password, salt); let raw = null;
      // Only a wrong lock key ends here: the password was changed since. Anything else stops the sign-in and leaves the keys alone.
      try { raw = await C.decrypt({ name: 'AES-GCM', iv, additionalData: text.encode(id) }, lock, ct); } catch (e) { if (e.name !== 'OperationError') throw e; }
      if (raw) return keep(id, had.pub, raw);
    }
    const pair = await C.generateKey(EC, true, ['deriveBits']), pub = b64(await C.exportKey('raw', pair.publicKey)), raw = await C.exportKey('pkcs8', pair.privateKey);
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await C.encrypt({ name: 'AES-GCM', iv, additionalData: text.encode(id) }, await lockKey(password, salt), raw);
    await call('set_keys', { p_pub: pub, p_box: [salt, iv, ct].map(b64).join('.') });
    await keep(id, pub, raw);
  }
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
  return { unlock, load, forget, seal, open, code, get pub() { return mine && mine.pub; } };
})();
