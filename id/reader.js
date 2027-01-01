'use strict';
// Reads text in pictures, on this phone only. Runs in the background so the camera stays smooth.
const SIMD = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
let core = null; const readers = {};
async function reader(lang) {
  if (!core) { importScripts(SIMD ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'); core = TesseractCore({ printErr() {}, print() {} }); }
  const m = await core;
  if (!readers[lang]) {
    const res = await fetch(lang + '.traineddata'); if (!res.ok) throw new Error('load');
    m.FS.writeFile(lang + '.traineddata', new Uint8Array(await res.arrayBuffer()));
    const api = new m.TessBaseAPI(); if (api.Init(null, lang)) throw new Error('init');
    api.SetPageSegMode(lang === 'mrz' ? 6 : 11); readers[lang] = api;
  }
  return [m, readers[lang]];
}
let line = Promise.resolve();
onmessage = e => { line = line.then(async () => {
  const { id, lang, image } = e.data;
  try {
    const [m, api] = await reader(lang); let text = '';
    if (image) { m.FS.writeFile('/input', new Uint8Array(image)); api.SetImageFile(); text = api.GetUTF8Text(); api.Clear(); m.FS.unlink('/input'); }
    postMessage({ id, text });
  } catch (x) { postMessage({ id, error: String(x) }); }
}); };
