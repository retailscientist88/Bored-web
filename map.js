'use strict';
// A small UAE map drawn on the phone. No map company is contacted, so nobody else learns where anyone taps.
window.UaeMap = (() => {
  const D = window.UAE, AREA = {}, REGION = {};
  for (const [id, name, region, lat, lon, x, y] of D.areas) AREA[id] = { id, name, region, lat, lon, x, y };
  for (const [id, name] of D.regions) REGION[id] = { id, name, areas: Object.values(AREA).filter(a => a.region === id) };
  const C = Math.cos(24.6 * Math.PI / 180);
  const nearest = (lat, lon) => {
    const d = a => Math.hypot((a.lon - lon) * C, a.lat - lat) * 111, best = Object.values(AREA).sort((a, b) => d(a) - d(b))[0];
    return d(best) <= 40 ? best : null;
  };
  // The part of the map to show, fitted to the box it's drawn in.
  function frame(region, w, h) {
    let [x0, y0, x1, y1] = D.box, pad = 0;
    if (region) { const a = REGION[region].areas, xs = a.map(p => p.x), ys = a.map(p => p.y); x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys); pad = Math.max(60, (x1 - x0) * .16, (y1 - y0) * .16); }
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    const k = Math.max((x1 - x0) / w, (y1 - y0) / h), vw = k * w, vh = k * h;
    return { x: (x0 + x1 - vw) / 2, y: (y0 + y1 - vh) / 2, w: vw, h: vh, k };
  }
  // chosen: Set of area ids. counts: people per area. pin: draw the choice as a pin.
  function draw(box, { region, chosen, counts, pin }) {
    const w = box.clientWidth, h = box.clientHeight; if (!w) return;
    const f = frame(region, w, h), k = f.k, used = [], esc = s => s.replace(/&/g, '&amp;'), sx = a => (a.x - f.x) / k, sy = a => (a.y - f.y) / k;
    const hit = b => used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]);
    const label = (t, x, y, r, strong) => {
      const len = t.length * 6.9 + 4;
      for (const [lx, ly, anchor] of [[x + r + 4, y, 'start'], [x - r - 4, y, 'end'], [x, y + r + 10, 'middle'], [x, y - r - 10, 'middle']]) {
        const l = anchor === 'start' ? lx : anchor === 'end' ? lx - len : lx - len / 2, b = [l, ly - 8, l + len, ly + 7];
        if (b[0] < 2 || b[2] > w - 2 || b[1] < 2 || b[3] > h - 2 || hit(b)) continue;
        used.push(b); return `<text x="${lx}" y="${ly + 4.5}" text-anchor="${anchor}" class="${strong ? 'on' : ''}">${esc(t)}</text>`;
      }
      return '';
    };
    let marks = '', words = '';
    if (!region) {
      for (const r of Object.values(REGION)) {
        const n = r.areas.reduce((t, a) => t + (counts[a.id] || 0), 0), on = r.areas.some(a => chosen.has(a.id)), m = { x: r.areas.reduce((t, a) => t + a.x, 0) / r.areas.length, y: r.areas.reduce((t, a) => t + a.y, 0) / r.areas.length };
        const x = sx(m), y = sy(m), R = n ? 14 : 8; used.push([x - R, y - R, x + R, y + R]);
        marks += `<circle cx="${x}" cy="${y}" r="${R}" class="${on ? 'on' : n ? 'has' : 'dot'}"/>${n ? `<text x="${x}" y="${y + 5}" text-anchor="middle" class="n">${n}</text>` : ''}`;
        words += label(r.name.split(' and ')[0], x, y, R, on);
      }
    } else {
      const list = [...REGION[region].areas].sort((a, b) => (chosen.has(b.id) - chosen.has(a.id)) || ((counts[b.id] || 0) - (counts[a.id] || 0)));
      for (const a of list) { const R = counts[a.id] ? 13 : chosen.has(a.id) ? 9 : 5; used.push([sx(a) - R, sy(a) - R, sx(a) + R, sy(a) + R]); }
      for (const a of list) {
        const x = sx(a), y = sy(a), n = counts[a.id], on = chosen.has(a.id), R = n ? 13 : on ? 9 : 5;
        marks += on && pin ? `<path d="M${x} ${y}c-4-11-14-15-14-26a14 14 0 0 1 28 0c0 11-10 15-14 26z" class="pin"/><circle cx="${x}" cy="${y - 26}" r="5" class="hole"/>`
          : `<circle cx="${x}" cy="${y}" r="${R}" class="${on ? 'on' : n ? 'has' : 'dot'}"/>${n ? `<text x="${x}" y="${y + 5}" text-anchor="middle" class="n">${n}</text>` : ''}`;
        words += label(a.name, x, y, R, on);
      }
    }
    box.innerHTML = `<svg width="${w}" height="${h}" aria-hidden="true"><svg width="${w}" height="${h}" viewBox="${f.x} ${f.y} ${f.w} ${f.h}"><path d="${D.land}" class="far"/>${D.uae.map(d => `<path d="${d}" class="uae" stroke-width="${1.4 * k}"/>`).join('')}</svg>${marks}${words}</svg>`;
    box.pick = (px, py) => {
      if (!region) { const X = f.x + px * k, Y = f.y + py * k, a = Object.values(AREA).sort((p, q) => Math.hypot(p.x - X, p.y - Y) - Math.hypot(q.x - X, q.y - Y))[0]; return { region: a.region }; }
      const a = [...REGION[region].areas].sort((p, q) => Math.hypot(sx(p) - px, sy(p) - py) - Math.hypot(sx(q) - px, sy(q) - py))[0];
      return Math.hypot(sx(a) - px, sy(a) - py) < 70 ? { area: a.id } : {};
    };
  }
  return { AREA, REGION, nearest, draw };
})();
