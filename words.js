'use strict';
// Shows abusive words as stars. Messages are sent as written, so a report still shows the host what was said.
// Built by design/words.py. Works one word at a time, so long or strange messages can't slow the phone.
window.clean = (() => {
  const LATIN = "fuck fucks fucked fucker fuckers fucking fuckin fuckface fuckhead fuk fck fcking motherfuck motherfucker motherfuckers motherfucking shit shits shitty shitting shithead shithole bullshit bitch bitches bitchy bitching asshole assholes arsehole arseholes bastard bastards cunt cunts dickhead dickheads cocksucker cocksuckers cocksucking pussy pussies slut sluts slutty whore whores wank wanker wankers wanking twat twats prick pricks fag fags faggot faggots nigger niggers nigga niggas retard retards retarded chutiya chutiye chutiyapa madarchod maderchod behenchod bhenchod benchod bhosdike bhosdi bhosadike gandu gaandu haramzada haramzadi haramzade harami kutiya lavda sharmuta sharmouta sharmoota kosomak kosomek kusomak manyak manyook myru mairu thayoli thendi kunna pundachi punda thevdiya thevidiya putangina tangina tarantado ulol".split(' '), OTHER = new Set("شرموطة شرموطه شرموط كسمك كسامك منيك منيوك قحبة قحبه عرص चूतिया चुतिया मादरचोद बहनचोद भोसड़ी भोसड़ीके गांडू हरामी हरामखोर കുണ്ണ തായോളി മൈര് മൈരെ പൂറി".split(' ').flatMap(w => [w, 'ال' + w, 'يا' + w, 'و' + w]).map(w => w.normalize('NFC')));
  const LEET = { '@': 'a', 4: 'a', 3: 'e', 1: 'i', '!': 'i', 0: 'o', $: 's', 5: 's' };
  // Repeated letters count (fuuuck), but doubled ones must stay doubled, so Niger is fine.
  const shape = new RegExp('^(?:' + LATIN.map(w => w.replace(/(.)\1*/g, r => r[0] + '{' + r.length + ',}')).join('|') + ')$'), byLength = {};
  for (const w of LATIN) (byLength[w.length] ||= []).push(w);
  const plain = s => s.toLowerCase().replace(/[@4310!$5]/g, c => LEET[c]);
  function bad(s) {
    if (OTHER.has(s)) return true;
    if (!/[a-z]/i.test(s)) return false;
    s = plain(s); if (!s.includes('*')) return shape.test(s);
    // f**k: same length, same letters where shown, and at least half of them shown.
    return s.length < 16 && s.replace(/\*/g, '').length * 2 >= s.length && (byLength[s.length] || []).some(w => [...w].every((c, i) => s[i] === c || (i && s[i] === '*')));
  }
  const word = t => {
    if (t.length > 60) return t;
    const core = t.replace(/^[._!*$@-]+|[._!*@-]+$/g, '').normalize('NFC');
    return core && (bad(core) || bad(core.replace(/[._-]/g, ''))) ? '****' : /[._-]/.test(core) ? t.split(/([._-]+)/).map(x => bad(x.replace(/^[!*]+|[!*]+$/g, '').normalize('NFC')) ? '****' : x).join('') : t;
  };
  return t => String(t ?? '').replace(/[\p{L}\p{N}\p{M}@$!*._-]+/gu, word);
})();
