'use strict';
// Reads an ID card, then checks that its photo matches a live selfie. Everything happens on this phone:
// pictures stay in memory, are never sent or saved, and are dropped at the end.
window.IdCheck = (() => {
  // ---- The three coded lines on the back of the card (ICAO 9303, size TD1)
  const swap = (s, m) => s.replace(/./g, c => m[c] || c);
  const digits = s => swap(s, { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' });
  const letters = s => swap(s, { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B' });
  const good = (s, check) => { let n = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; n += (c === '<' ? 0 : c <= '9' ? +c : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3]; } return String(n % 10) === check; };
  const pad = (s, n) => { s = s.replace(/<+$/, ''); return s.length > n ? null : s.padEnd(n, '<'); };
  const title = s => s.toLowerCase().split(' ').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  function names(l) {
    l = letters(l); const cut = l.indexOf('<<'); if (cut < 1 || !/^[A-Z<]+$/.test(l)) return null;
    // Long runs of filler sometimes read as K or C at the very end.
    const given = l.slice(cut + 2).split('<<')[0];
    return [l.slice(0, cut), given].map(s => s.replace(/</g, ' ').trim());
  }
  function date(s, past) {
    const y = 2000 + +s.slice(0, 2), m = +s.slice(2, 4), d = +s.slice(4, 6), t = new Date(y, m - 1, d); if (t.getMonth() !== m - 1 || t.getDate() !== d) return null;
    if (past && t > new Date()) t.setFullYear(y - 100); return t;
  }
  function parse(text) {
    const rows = text.toUpperCase().replace(/[«‹]/g, '<').split('\n').map(l => l.replace(/[^A-Z0-9<]/g, '')).filter(l => l.length > 14);
    for (let i = 1; i < rows.length; i++) {
      const m = /^([0-9A-Z]{6})([0-9A-Z])([MFX<])([0-9A-Z]{6})([0-9A-Z])([0-9A-Z<]{3})([0-9A-Z<]*)([0-9A-Z])$/.exec(rows[i]); if (!m) continue;
      const [b, bc, e, ec, all] = [m[1], m[2], m[4], m[5], m[8]].map(digits), opt2 = pad(m[7], 11); if (!good(b, bc) || !good(e, ec) || opt2 === null) continue;
      for (let a = i - 1; a >= 0; a--) {
        const f = rows[a]; if (f.length < 15 || !'IAC'.includes(f[0])) continue;
        const rest = pad(f.slice(15), 15), n = f.slice(5, 14), nc = digits(f[14]); if (rest === null) continue;
        for (const num of [n, digits(n), n[0] + digits(n.slice(1))]) for (const opt of [rest, digits(rest)]) {
          if (!good(num, nc) || !good(num + nc + opt + b + bc + e + ec + opt2, all)) continue;
          for (let c = i + 1; c < rows.length; c++) {
            const who = names(rows[c]); if (!who) continue; const born = date(b, true), ends = date(e); if (!born || !ends) return null;
            return { sur: who[0], given: who[1], sex: m[3], born, ends, id: opt.replace(/</g, '') };
          }
        }
      }
    }
    return null;
  }
  const age = born => { const t = new Date(); return t.getFullYear() - born.getFullYear() - (t.getMonth() < born.getMonth() || (t.getMonth() === born.getMonth() && t.getDate() < born.getDate()) ? 1 : 0); };
  const range = a => a < 25 ? '18–24' : a >= 60 ? '60+' : `${a - a % 5}–${a - a % 5 + 4}`;
  // Does the front show the same ID number or birth date as the back? Allows two misread digits in the 15-digit number.
  function agrees(front, card) {
    const two = n => String(n).padStart(2, '0'), b = card.born, day = new RegExp(`${two(b.getDate())}[/.\\- ]{1,2}${two(b.getMonth() + 1)}[/.\\- ]{1,2}${b.getFullYear()}`);
    if (day.test(front)) return true;
    if (!/^\d{9,15}$/.test(card.id)) return false;
    for (const l of front.split('\n')) { const d = digits(l.toUpperCase()).replace(/\D/g, ''); for (let i = 0; i + card.id.length <= d.length; i++) { let miss = 0; for (let j = 0; j < card.id.length; j++) if (d[i + j] !== card.id[j]) miss++; if (miss <= 2) return true; } }
    return false;
  }

  // ---- The tools, loaded only when someone starts a check
  const MATCH = .5, SAME = .5;
  let reader = null, waiting = {}, n = 0, ready = null;
  const read = (image, lang) => new Promise((ok, no) => { const id = ++n; waiting[id] = [ok, no]; reader.postMessage({ id, lang, image }, image ? [image] : []); });
  function load() {
    return ready ||= (async () => {
      reader = new Worker('id/reader.js');
      reader.onmessage = e => { const w = waiting[e.data.id]; delete waiting[e.data.id]; if (w) e.data.error ? w[1](new Error(e.data.error)) : w[0](e.data.text); };
      reader.onerror = () => { for (const k in waiting) waiting[k][1](new Error('reader')); waiting = {}; };
      const script = window.faceapi ? null : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'id/face-api.js'; s.onload = ok; s.onerror = () => no(new Error('script')); document.head.append(s); });
      await Promise.all([read(null, 'mrz'), read(null, 'eng'), script]);
      const f = faceapi; try { await f.tf.setBackend('webgl'); } catch {} if (f.tf.getBackend() !== 'webgl') await f.tf.setBackend('cpu'); await f.tf.ready();
      await Promise.all(['tinyFaceDetector', 'faceLandmark68Net', 'faceRecognitionNet', 'faceExpressionNet'].map(k => f.nets[k].loadFromUri('id')));
      await f.detectAllFaces(Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), new f.TinyFaceDetectorOptions({ inputSize: 160 })).withFaceLandmarks().withFaceExpressions().withFaceDescriptors();
    })().catch(e => { ready = null; if (reader) reader.terminate(); reader = null; throw e; });
  }
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const mean = l => l[0].map((_, i) => l.reduce((t, d) => t + d[i], 0) / l.length);
  function grey(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, head = new TextEncoder().encode(`P5\n${c.width} ${c.height}\n255\n`), out = new Uint8Array(head.length + c.width * c.height);
    out.set(head); for (let i = 0, o = head.length; i < d.length; i += 4) out[o++] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; return out.buffer;
  }

  // ---- One run of the check
  const pause = ms => new Promise(r => setTimeout(r, ms));
  class Stop extends Error { constructor(head, why) { super(head); this.head = head; this.why = why; } }
  let box = null, stream = null, token = 0;
  const q = s => box.querySelector(s);
  function say(head, hint) { if (!box) return; if (q('#id-h').textContent !== head) q('#id-h').textContent = head; if (q('#id-p').textContent !== hint) q('#id-p').textContent = hint; }
  const hint = t => say(q('#id-h').textContent, t);
  function off() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; }
  async function camera(front, alive) {
    off(); const v = q('video'); box.dataset.step = front ? 'face' : 'card';
    let got; try { got = await navigator.mediaDevices.getUserMedia({ audio: false, video: front ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } }); }
    catch (e) { throw e && e.name === 'NotAllowedError' ? new Stop('Halo needs the camera', 'Allow the camera for Halo in your phone\'s or browser\'s settings, then try again.') : new Stop('The camera didn\'t open', 'Close other apps that use the camera, then try again.'); }
    if (!alive()) { got.getTracks().forEach(t => t.stop()); return; } stream = got;
    v.srcObject = stream; await v.play().catch(() => {}); for (let i = 0; i < 100 && !v.videoWidth; i++) await pause(50);
  }
  // The part of the camera picture inside the card outline on screen.
  function card(part = 1, wide = 1500) {
    const v = q('video'), r = v.getBoundingClientRect(), g = q('#id-g').getBoundingClientRect(), k = Math.max(r.width / v.videoWidth, r.height / v.videoHeight), m = .04;
    const x = (g.left - r.left - r.width / 2) / k + v.videoWidth / 2, y = (g.top - r.top - r.height / 2) / k + v.videoHeight / 2, w = g.width / k, h = g.height / k;
    const c = document.createElement('canvas'), sx = x - w * m, sw = w * (1 + 2 * m), sy = y + h * (1 - part) - h * m, sh = h * (part + 2 * m); c.width = wide; c.height = Math.round(wide * sh / sw);
    c.getContext('2d', { willReadFrequently: true }).drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height); return c;
  }
  async function scan(alive) {
    const f = faceapi, eye = size => new f.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: .5 });
    // Front: the photo, and pictures to read once the back says what to look for.
    await camera(false, alive); if (!alive()) return null; say('Front of your ID', 'Fit the card inside the outline, flat and in good light.');
    let faces = [], fronts = [], since = Date.now();
    while (faces.length < 4) {
      await pause(120); if (!alive()) return null;
      const c = card(), d = await f.detectSingleFace(c, eye(416)).withFaceLandmarks().withFaceDescriptor();
      if (d && d.detection.box.width > 110) { if (faces.length && dist(faces[0], d.descriptor) > .45) { faces = []; fronts = []; } faces.push([...d.descriptor]); fronts.push(grey(c)); hint('Photo found. Keep still…'); }
      else if (Date.now() - since > 12000) hint('I can\'t see the photo clearly yet. Move closer, or try brighter light.');
    }
    const photo = mean(faces), front = Promise.all(fronts.slice(1).map(g => read(g, 'eng'))).then(t => t.join('\n')); front.catch(() => {});
    say('Now the back', 'Turn the card over. Keep the three coded lines sharp and free of glare.'); if (navigator.vibrate) navigator.vibrate(60);
    // Back: two readings have to agree, because names carry no check digit.
    // Each try uses a slightly different crop and size, so one stubborn digit doesn't block it.
    let found = null, go = 0; const seen = {}, TRY = [[.55, 1500], [.5, 1260], [.6, 1740], [.52, 1120], [.57, 1620]]; since = Date.now();
    while (!found) {
      await pause(150); if (!alive()) return null;
      const got = parse(await read(grey(card(...TRY[go++ % TRY.length])), 'mrz')); if (!alive()) return null;
      if (got) { const sig = JSON.stringify(got); if (seen[sig]) found = got; else { seen[sig] = 1; hint('Reading it. Keep still…'); } }
      else if (Date.now() - since > 15000) hint('I can\'t read the coded lines yet. Move closer, keep still and avoid glare.');
    }
    if (found.ends < new Date(new Date().toDateString())) throw new Stop('This ID has expired', 'Try again with a card that\'s still valid.');
    if (age(found.born) < 18) throw new Stop('Halo is for people 18 and over', 'This card can\'t be used to join.');
    say('Checking both sides', 'This takes a few seconds.');
    if (!agrees(await front, found)) throw new Stop('The two sides don\'t match', 'The front and back differ, or the front wasn\'t clear. Scan both sides of the same card again, without glare.');
    if (!alive()) return null;
    // Selfie: start straight, do two moves in a random order, end straight. All the same person.
    await camera(true, alive); if (!alive()) return null; since = Date.now();
    const pick = ['left', 'right', 'smile'].map(m => [crypto.getRandomValues(new Uint32Array(1))[0], m]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 2);
    const ASK = { left: ['Turn your head to your left', 'Then look back at the camera.'], right: ['Turn your head to your right', 'Then look back at the camera.'], smile: ['Give a big smile', 'Then relax.'] };
    let start = null, shots = [], step = 0, rest = false, did = false, lost = 0; const again = () => { start = null; shots = []; step = 0; rest = did = false; };
    say('Look at the camera', 'Put the card away and hold the phone at eye level.');
    for (;;) {
      await pause(40); if (!alive()) return null;
      if (Date.now() - since > 90000) throw new Stop('That took too long', 'Find a well-lit spot, then try again.');
      const v = q('video'), all = await f.detectAllFaces(v, eye(320)).withFaceLandmarks().withFaceExpressions(), d = all[0];
      if (all.length !== 1) { if (all.length > 1 || ++lost > 8) { again(); say('Look at the camera', all.length ? 'Only one person should be in view.' : 'I can\'t see your face yet.'); } continue; }
      lost = 0; if (d.detection.box.width < Math.min(v.videoWidth, v.videoHeight) * .28) { hint('Move a little closer.'); continue; }
      // Where the nose sits between the edges of the face: about half way when looking straight.
      const p = d.landmarks.positions, at = (p[30].x - p[0].x) / (p[16].x - p[0].x), straight = at > .4 && at < .6, happy = d.expressions.happy;
      const shot = async () => { const s = await f.detectSingleFace(v, eye(320)).withFaceLandmarks().withFaceDescriptor(); if (s) { const x = [...s.descriptor]; if (shots.length && dist(shots[0], x) > SAME) shots = []; shots.push(x); } return shots.length >= 3; };
      if (!start) { if (!straight) { say('Look at the camera', 'Face forward.'); continue; } if (await shot()) { start = mean(shots); shots = []; say(...ASK[pick[0]]); } continue; }
      if (step < 2) {
        const m = pick[step];
        // Each move starts and ends at rest, so a still photo can't pass. The camera's view isn't mirrored here.
        if (!rest) rest = straight && (m !== 'smile' || happy < .5); else if (!did) did = m === 'left' ? at > .66 : m === 'right' ? at < .34 : happy > .85;
        else if (straight) { step++; rest = did = false; say(...(step < 2 ? ASK[pick[step]] : ['Hold still', 'Face forward. Almost done.'])); }
        continue;
      }
      if (straight && await shot()) {
        const end = mean(shots), far = Math.max(dist(photo, start), dist(photo, end)); off();
        if (dist(start, end) > SAME) throw new Stop('The selfie changed partway', 'The same person needs to stay in view. Try again.');
        if (far > MATCH) throw new Stop('The faces didn\'t match', `Glasses, shadows or an old card photo can cause this. Test score ${far.toFixed(2)}; a match needs ${MATCH} or lower.`);
        const a = age(found.born);
        return { first: title(found.given.split(' ')[0] || found.sur).slice(0, 40), full: title(found.given + ' ' + found.sur).slice(0, 80), gender: { M: 'Man', F: 'Woman' }[found.sex] || 'Other', age: range(a) };
      }
    }
  }

  // ---- Screens. Gives back the details, or null if they stop.
  let quit = null;
  // The phone's back button ends the check, like Cancel.
  const cancel = () => { if (box && quit) quit(null); };
  function run() {
    return new Promise(done => {
      const mine = ++token, alive = () => mine === token && !!box;
      box = document.createElement('div'); box.id = 'idc'; document.querySelector('#app').append(box); document.querySelector('#view').inert = document.querySelector('#tabs').inert = true;
      const end = r => { token++; off(); if (reader) reader.terminate(); reader = null; waiting = {}; ready = null; box.remove(); box = null; document.querySelector('#view').inert = document.querySelector('#tabs').inert = false; document.removeEventListener('visibilitychange', hide); done(r); };
      quit = end;
      const page = (h, body, buttons) => { off(); box.dataset.step = 'page'; box.innerHTML = `<div class="pad"><h2 tabindex="-1"></h2>${body}<div class="end">${buttons.map(([t, c], i) => `<button type="button" class="btn ${c || ''}" data-i="${i}">${t}</button>`).join('')}</div></div>`; q('h2').textContent = h; q('h2').focus(); box.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => buttons[b.dataset.i][2](); }); };
      const fail = (h, why) => { page(h, '<p></p>', [['Try again', '', begin], ['Not now', 'alt', () => end(null)]]); q('p').textContent = why; };
      let round = 0;
      async function begin() {
        const r = ++round, on = () => alive() && r === round;
        box.dataset.step = 'wait'; box.innerHTML = '<video playsinline muted autoplay></video><div id="id-g"></div><div class="idp" role="status"><h3 id="id-h"></h3><p id="id-p"></p><button type="button" class="btn alt">Cancel</button></div>'; q('.btn').onclick = () => end(null);
        say('Getting ready', 'The first time downloads about 18 MB, so Wi-Fi helps.');
        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Stop('No camera here', 'Open Halo on a phone with a camera.');
          try { await load(); } catch { throw new Stop('The checker couldn\'t start', 'Check your connection and try again. Older phones may not support it.'); }
          if (!on()) return; const got = await scan(on); if (!got || !on()) return;
          page('ID and selfie matched', '<dl><dt>Name</dt><dd></dd><dt>Gender</dt><dd></dd><dt>Age range</dt><dd></dd></dl><p class="s">These come from your card and can\'t be edited. The pictures have been deleted. Long names can be cut short on the card itself.</p>', [['Use these', '', () => end(got)], ['Scan again', 'alt', begin]]);
          box.querySelectorAll('dd').forEach((e, i) => { e.textContent = [got.full, got.gender, got.age][i]; });
        } catch (e) { if (on()) e instanceof Stop ? fail(e.head, e.why) : fail('Something went wrong', 'Close Halo and try once more.'); }
      }
      const hide = () => { if (document.hidden && box && ['card', 'face', 'wait'].includes(box.dataset.step)) { round++; fail('The check was paused', 'Keep Halo open until it finishes.'); } };
      document.addEventListener('visibilitychange', hide);
      page('Check your ID', `<p>You'll scan the front and back of your national ID, then take a live selfie.</p>
<div class="card list"><p><b>It stays on your phone.</b> Your ID pictures, ID number, birth date and face are never sent or saved.</p><p><b>Halo keeps three things:</b> your name, gender and age range. They come from the card and can't be changed later.</p><p><b>Your name stays hidden</b> until you choose to share it in a chat.</p></div>`, [['I agree, start', '', begin], ['Not now', 'alt', () => end(null)]]);
    });
  }
  return { run, cancel, parse, agrees, range };
})();
