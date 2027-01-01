'use strict';
// Fingerprint or face unlock. After the first sign-in this phone keeps a sign-in token, never the password.
// The phone itself checks the fingerprint or face. Halo only learns yes or no.
window.Lock = (() => {
  const KEY = 'halo-lock', b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un = t => Uint8Array.from(atob(t), c => c.charCodeAt(0)), rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const off = () => { try { localStorage.removeItem(KEY); } catch {} };
  const can = async () => { try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
  const on = user => { const k = get(); return !!k && k.user === user; };
  async function enable(user, name) {
    const c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Halo' }, user: { id: rnd(16), name, displayName: name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } });
    const pub = c.response.getPublicKey(); if (!pub) throw new Error('key');
    localStorage.setItem(KEY, JSON.stringify({ user, id: b64(c.rawId), pub: b64(pub), alg: c.response.getPublicKeyAlgorithm() }));
  }
  // ES256 signatures arrive wrapped (DER); the browser's checker wants the two plain numbers.
  const plain = d => { let i = 2 + (d[1] & 128 ? d[1] & 127 : 0); const out = new Uint8Array(64); for (const end of [32, 64]) { const n = d[i + 1]; let v = d.slice(i + 2, i + 2 + n); while (v.length > 32) v = v.slice(1); out.set(v, end - v.length); i += 2 + n; } return out; };
  let stop = null;
  const cancel = () => { if (stop) stop.abort(); stop = null; };
  async function ask() {
    cancel(); const mine = stop = new AbortController();
    const k = get(), challenge = rnd(32); if (!k) return false;
    const r = (await navigator.credentials.get({ signal: mine.signal, publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: un(k.id), transports: ['internal'] }], userVerification: 'required', timeout: 60000 } })).response;
    const said = JSON.parse(new TextDecoder().decode(r.clientDataJSON)), auth = new Uint8Array(r.authenticatorData), want = b64(challenge).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (said.type !== 'webauthn.get' || said.challenge !== want || said.origin !== location.origin || !(auth[32] & 4)) return false;
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', r.clientDataJSON)), all = new Uint8Array(auth.length + 32); all.set(auth); all.set(hash, auth.length);
    const ec = k.alg === -7, how = ec ? { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, key = await crypto.subtle.importKey('spki', un(k.pub), how, false, ['verify']);
    return crypto.subtle.verify(how, key, ec ? plain(new Uint8Array(r.signature)) : r.signature, all);
  }
  return { can, on, enable, off, ask, cancel };
})();
