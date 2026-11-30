'use strict';
/* =========================================================
   Teil suchen – „Hab ich das Teil schon, und wo liegt es?“
   Läuft komplett offline: Kästchenliste (S.locs), Sets (S.sets) und der
   einmal geladene Teilekatalog (Rebrickable, IndexedDB-Schlüssel 'cat').
   Die Such-Logik (fNorm, fTokens, fMatch, fScore) ist bewusst ohne DOM
   geschrieben, damit sie sich 1:1 in die native App übertragen lässt.
   ========================================================= */

/* ---------- Katalog ---------- */
// CAT.parts: [[teilenummer, name, kategorie-id, bild (ohne Präfix), bricklink-nummern]]
const CAT = { parts: null, cats: {}, at: null, n: 0, loading: false };
const IMG_PRE = 'https://cdn.rebrickable.com/media/parts/';
const catImg = s => !s ? '' : s.startsWith('https://') ? s : IMG_PRE + s;
async function catOpen() {
  if (CAT.parts) return;
  try { const c = await idb.get('cat'); if (c && Array.isArray(c.parts)) Object.assign(CAT, { parts: c.parts, cats: c.cats || {}, at: c.at, n: c.parts.length }); } catch (e) {}
  if (!CAT.parts) CAT.parts = [];
  fIndex = null;
}

/* ---------- Normalisieren & Synonyme (Deutsch → Rebrickable-Englisch) ---------- */
const fNorm = t => String(t || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[°"'()\[\],;:–—-]/g, ' ')
  .replace(/(\d)\s*x\s*(?=\d)/g, '$1x')
  .replace(/\s+/g, ' ').trim();
const STOP = new Set(['mit', 'und', 'the', 'with', 'and', 'a', 'der', 'die', 'das', 'ein', 'eine', 'fuer', 'von', 'auf', 'am', 'an']);
const SYN = {
  stein: ['brick'], steine: ['brick'], platte: ['plate'], platten: ['plate'], fliese: ['tile'], fliesen: ['tile'],
  schraege: ['slope'], schraegen: ['slope'], dachstein: ['slope'], keil: ['wedge'], keilplatte: ['wedge plate'],
  bogen: ['arch'], rund: ['round'], runde: ['round'], gebogen: ['curved'], invers: ['inverted'], umgedreht: ['inverted'],
  scharnier: ['hinge'], scharnierplatte: ['hinge plate'], scharnierstein: ['hinge brick'], winkel: ['bracket'],
  achse: ['axle'], achsen: ['axle'], achsloch: ['axle hole'], zahnrad: ['gear'], rad: ['wheel'], felge: ['wheel'], reifen: ['tire', 'tyre'],
  griff: ['handle', 'grip', 'bar'], stange: ['bar'], kugel: ['ball'], kugelgelenk: ['ball joint'], kugelpfanne: ['socket'],
  noppe: ['stud'], noppen: ['stud'], loch: ['hole'], loecher: ['holes'], pinloch: ['pin hole'], verbinder: ['connector'],
  duenn: ['thin'], dick: ['thick'], ecke: ['corner'], makkaroni: ['macaroni'], paneel: ['panel'], zaun: ['fence'],
  fenster: ['window'], tuer: ['door'], rahmen: ['frame'], kegel: ['cone'], schuessel: ['dish'], kuppel: ['dome'],
  zylinder: ['cylinder'], halb: ['half'], viertel: ['quarter'], doppelt: ['double'], dreifach: ['triple'],
  rille: ['groove'], rillen: ['ribbed', 'groove'], gerillt: ['ribbed'], ohne: ['without'], seitlich: ['side'],
  oben: ['top'], unten: ['bottom'], ende: ['end'], enden: ['ends'], links: ['left'], rechts: ['right'],
  minifigur: ['minifig'], figur: ['minifig'], kopf: ['head'], haare: ['hair'], hut: ['hat'], helm: ['helmet'],
  waffe: ['weapon'], schwert: ['sword'], blume: ['flower'], blatt: ['leaf', 'plant'], pflanze: ['plant'], edelstein: ['jewel', 'gem'],
  kette: ['chain'], schlauch: ['hose'], antenne: ['antenna'], schild: ['shield', 'sign'], flagge: ['flag'], fahne: ['flag'],
  zahn: ['tooth'], zaehne: ['teeth', 'tooth'], kralle: ['claw'], krallen: ['claw'], rohr: ['tube', 'pipe'], gitter: ['grille', 'lattice', 'grill'],
  mauer: ['masonry'], mauerwerk: ['masonry'], wand: ['wall'], drehscheibe: ['turntable'], buchse: ['bush'], zahnstange: ['rack'],
  facette: ['facet'], abgeschnitten: ['cut'], aussparung: ['cutout', 'cut'], gewoelbt: ['curved', 'domed'], offen: ['open'], offene: ['open'],
  hohl: ['hollow'], spitz: ['pointed'], fluegel: ['wing'], leiter: ['ladder'], kran: ['crane'], haken: ['hook'], seil: ['string', 'rope'],
  rutsche: ['slide'], dach: ['roof'], glas: ['glass'], transparent: ['trans'], gelenk: ['joint', 'hinge'], schiene: ['rail', 'track'],
  tuerschiene: ['door rail'], halter: ['holder'], kerze: ['candle'], fass: ['barrel'], kiste: ['crate', 'box'], tier: ['animal'], pferd: ['horse'],
  baum: ['tree'], fels: ['rock'], log: ['log'], baumstamm: ['log'], technik: ['technic'], liftarm: ['liftarm', 'beam'], pneumatik: ['pneumatic'],
  feder: ['spring'], motor: ['motor'], licht: ['light'], lampe: ['lamp', 'light'], stuetze: ['support'], traeger: ['girder', 'support']
};
// Suchbegriff → Liste von Wörtern; jedes Wort hat Alternativen (Deutsch + Englisch)
function fTokens(q) {
  return fNorm(q).split(' ').filter(t => t && !STOP.has(t)).map(t => [t, ...(SYN[t] || []), ...(t.length > 4 && /n$/.test(t) && SYN[t.slice(0, -1)] ? SYN[t.slice(0, -1)] : [])]);
}
const isNum = t => /^\d{3,}[a-z0-9]*$/.test(t) && !/^\d+x\d/.test(t);
// Jeder Suchbegriff muss passen (irgendeine Alternative als Teilwort)
function fMatch(hay, toks) { return toks.every(alts => alts.some(a => hay.includes(a))); }
// Punkte: eigenes Kästchen zuerst, dann exakte Nummer
function fScore(e, toks) {
  let s = e.boxes.length ? 1000 : e.near ? 500 : 0;
  const t0 = toks[0] && toks[0][0];
  if (toks.length === 1 && isNum(t0)) { if (e.k === t0) s += 300; else if (e.k.startsWith(t0)) s += 100; }
  if (e.sets) s += 20;
  return s - e.k.length * 0.1;
}

/* ---------- Index aus Kästchen, Sets und Katalog ---------- */
let fIndex = null, fIndexKey = '';
function fBuild() {
  const key = [S.locs.updated, CAT.at, CAT.n, Object.keys(S.sets).length, VGROUPS.length].join('|');
  if (fIndex && key === fIndexKey) return fIndex;
  const m = new Map();
  const get = (num) => { const k = norm(num); let e = m.get(k); if (!e) { e = { k, p: String(num), names: [], img: '', cat: null, bl: [] }; m.set(k, e); } return e; };
  for (const r of CAT.parts || []) { const e = get(r[0]); e.names.push(r[1]); e.cat = r[2]; e.img = r[3]; if (r[4]) e.bl = String(r[4]).split(',').map(norm); }
  const B = S.locs.boxes || {};
  for (const b in B) for (const p of splitParts(B[b].parts)) { const e = get(p); if (B[b].name && !e.names.includes(B[b].name)) e.names.unshift(B[b].name); }
  const need = {};
  for (const s of Object.values(S.sets)) for (const it of s.items) {
    if (it.kind === 'fig') continue;
    const e = get(it.part); if (!e.img && it.img) e.img = it.img; if (!e.names.length) e.names.push(it.name);
    if (!s.bagged && !it.done && it.found < it.qty) (need[e.k] ??= new Set()).add(s.num);
  }
  const refs = (S.review && S.review.refs) || {};
  for (const e of m.values()) {
    if (!e.img && refs[e.k]) e.img = refs[e.k];
    e.hay = fNorm(e.p + ' ' + e.bl.join(' ') + ' ' + e.names.join(' '));
    e.sets = need[e.k] ? need[e.k].size : 0;
    e.boxes = S.locs.map[e.k] || [];
    if (!e.boxes.length) for (const b of e.bl) if (S.locs.map[b]) { e.boxes = S.locs.map[b]; break; }
  }
  // Kein Bild für diese Nummer (z. B. alte Formnummer 3070 statt 3070b)? Dann das Bild einer Variante nehmen
  for (const e of m.values()) if (!e.img) {
    const base = e.k.replace(/(pr|pat|px|pb)\d+[a-z]*$/, '');
    for (const k of [e.k + 'b', e.k + 'a', base, base.replace(/[a-z]+$/, ''), ...variantsOf(e.k), ...e.bl]) { const o = m.get(k); if (o && o !== e && o.img) { e.img = o.img; break; } }
  }
  fIndex = [...m.values()]; fIndexKey = key;
  return fIndex;
}
// Wo könnte es sonst liegen? Drucke/Unterformen (3068bpr… → 3068b → 3068) und Rebrickable-Varianten
function fNear(e) {
  if (e.boxes.length) return [];
  const out = [], seen = new Set();
  const base = e.k.replace(/(pr|pat|px|pb)\d+[a-z]*$/, ''), bare = base.replace(/[a-z]+$/, '');
  for (const k of [base, bare, ...variantsOf(e.k), ...variantsOf(base)]) {
    if (!k || k === e.k || seen.has(k)) continue; seen.add(k);
    const b = S.locs.map[k]; if (b && b.length) out.push({ via: k, boxes: b });
  }
  return out;
}
function fSearch(q, limit = 40) {
  const toks = fTokens(q); if (!toks.length) return [];
  const idx = fBuild(), res = [];
  const onlyOwn = fNorm(q).length < 3;
  for (const e of idx) {
    if (onlyOwn && !e.boxes.length) continue;
    if (fMatch(e.hay, toks)) res.push(e);
  }
  for (const e of res) { e.nearL = fNear(e); e.near = e.nearL.length > 0; }
  return res.sort((a, b) => fScore(b, toks) - fScore(a, toks)).slice(0, limit);
}

/* ---------- Kategorien auf Deutsch ---------- */
const CAT_DE = { 'Bricks': 'Steine', 'Bricks Curved': 'Steine gebogen', 'Bricks Round and Cones': 'Steine rund, Kegel', 'Bricks Special': 'Steine speziell', 'Bricks Sloped': 'Schrägen', 'Bricks Wedged': 'Keile', 'Plates': 'Platten', 'Plates Angled': 'Keilplatten', 'Plates Round Curved and Dishes': 'Platten rund, Schüsseln', 'Plates Special': 'Platten speziell', 'Tiles': 'Fliesen', 'Tiles Round and Curved': 'Fliesen rund', 'Tiles Special': 'Fliesen speziell', 'Technic Beams': 'Technic Liftarme', 'Technic Beams Special': 'Technic Liftarme speziell', 'Technic Bricks': 'Technic Steine', 'Technic Axles': 'Technic Achsen', 'Technic Pins': 'Technic Pins', 'Technic Connectors': 'Technic Verbinder', 'Technic Bushes': 'Technic Buchsen', 'Technic Gears': 'Technic Zahnräder', 'Technic Panels': 'Technic Paneele', 'Technic Special': 'Technic speziell', 'Technic Steering, Suspension and Engine': 'Technic Lenkung, Motor', 'Hinges, Arms and Turntables': 'Scharniere, Arme, Drehscheiben', 'Bars, Ladders and Fences': 'Stangen, Leitern, Zäune', 'Windows and Doors': 'Fenster und Türen', 'Panels': 'Paneele', 'Wheels and Tyres': 'Räder und Reifen', 'Minifig Accessories': 'Minifig-Zubehör', 'Plants and Animals': 'Pflanzen und Tiere', 'Flags, Signs, Plastics and Cloth': 'Fahnen, Schilder, Stoff', 'Pneumatics': 'Pneumatik', 'Supports, Girders and Cranes': 'Träger und Stützen', 'Containers': 'Behälter', 'Baseplates': 'Grundplatten', 'Rock': 'Felsen', 'Clips': 'Clips', 'Magnets and Holders': 'Magnete und Halter', 'Tubes and Hoses': 'Rohre und Schläuche', 'String, Bands and Reels': 'Schnüre und Bänder', 'Transportation - Land': 'Fahrzeugteile', 'Transportation - Sea and Air': 'Schiffs- und Flugteile', 'Minifig Heads': 'Minifig-Köpfe', 'Minifig Headwear': 'Minifig-Kopfbedeckung', 'Minifig Lower Body': 'Minifig-Beine', 'Minifig Upper Body': 'Minifig-Oberkörper' };
const catName = id => { const n = CAT.cats[id]; return n ? (CAT_DE[n] || n) : 'Ohne Kategorie'; };

/* ---------- Ansicht ---------- */
let findQ = '', findT = null;
function fBoxChips(boxes) { return boxes.map(b => `<a class="nr" href="#box/${esc(b)}">${esc(b)}</a>`).join(''); }
function fRow(e) {
  const nm = e.names[0] || '';
  const alt = e.names.find(n => n !== nm && /[a-z]/i.test(n));
  let where;
  if (e.boxes.length) where = `<div class="fhave"><span>Hast du in</span>${fBoxChips(e.boxes)}</div>`;
  else if (e.near) where = `<div class="fnear"><span>Nicht erfasst – ähnlich:</span>${e.nearL.map(x => `<span class="mut">${esc(x.via)}</span>${fBoxChips(x.boxes)}`).join('')}</div>`;
  else where = `<div class="fno">Nicht in deinen Kästchen</div>`;
  const ph = !e.img && e.boxes.length && typeof rvMain === 'function' && rvMain(e.boxes[0]);
  const pic = ph ? `<img class="fimg" data-fph="${esc(ph.id)}" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">` : img(catImg(e.img), 'fimg');
  return `<div class="frow${e.boxes.length ? ' own' : ''}">${pic}<div class="finfo"><b>${esc(e.p)}</b> <span>${esc(nm)}</span>${alt ? `<small class="mut">${esc(alt)}</small>` : ''}${e.sets ? `<small class="fneed">gesucht von ${fmt(e.sets)} offenen ${e.sets === 1 ? 'Set' : 'Sets'}</small>` : ''}${where}</div></div>`;
}
function fResults() {
  const q = findQ.trim();
  if (!q) return fGallery();
  const r = fSearch(q);
  if (!r.length) return `<p class="empty">Nichts gefunden für „${esc(q)}“.${CAT.n ? '' : ' Mit geladenem Katalog findest du auch Teile, die noch in keinem Kästchen sind.'}</p>`;
  const own = r.filter(e => e.boxes.length).length;
  return `<p class="mut fsum">${own ? `<b>${fmt(own)}</b> davon in deinen Kästchen` : 'Keins davon in deinen Kästchen'}${r.length >= 40 ? ' · genauer suchen für mehr' : ''}</p>` + r.map(fRow).join('');
}
/* ---------- Tipp-Filter: Form, Größe, Merkmale (ohne Tippen von Text) ---------- */
// Reine Logik: aus Name(n) und Teilenummer eines Kästchens die Merkmale ableiten
const FORMS = [
  ['technic', 'Technic', /technic|liftarm|pneumati|\bbush|buchse|zahnrad|\bgears?\b|^(axle|achse|pin)\b/],
  ['fliese', 'Fliese', /fliese|\btile/],
  ['platte', 'Platte', /platte|\bplate|bracket|winkel|jumper|schuessel|\bdish/],
  ['schraege', 'Schräge', /schraege|slope|\bkeil\b|wedge|dachstein|\barch|\bbogen/],
  ['stein', 'Stein', /\bsteine?\b|scharnierstein|brick|kegel|\bcone/],
  ['sonst', 'Sonstiges', /./]
];
const SIZES = ['1x1', '1x2', '1x3', '1x4', '1x5+', '2x2', '2x3', '2x4', '2x5+', '3x3+', 'ohne'];
const FEATS = [
  ['clip', 'Clip', /clip/], ['griff', 'Griff / Stange', /griff|handle|\bbar\b|stange/], ['loch', 'Loch', /loch|loech|hole/],
  ['kugel', 'Kugel', /kugel|\bball|socket|pfanne/], ['scharnier', 'Scharnier', /scharnier|hinge|drehscheibe|turntable/], ['rund', 'Rund', /\brund|round|kegel|cone|dome|kuppel|schuessel|dish/],
  ['gebogen', 'Gebogen', /gebogen|curved|makkaroni|macaroni|\barch|\bbogen/], ['invers', 'Invers', /invers/], ['seitlich', 'Noppen seitlich', /noppen? (an|seitlich)|seitlich.*noppe|studs? on (side|edge|\d)|side studs?|headlight|scroll/], ['winkel', 'Winkel', /winkel|bracket/],
  ['ecke', 'Ecke / Keil', /ecke|corner|\bkeil|wedge|facet/], ['zaehne', 'Zähne / Krallen', /zaehne|zahn|tooth|teeth|kralle|claw/]
];
function fSize(hay) {
  const m = /(\d+(?:\/\d+)?)x(\d+(?:\/\d+)?)/.exec(hay); if (!m) return 'ohne';
  let [x, y] = [parseFloat(m[1]), parseFloat(m[2])].sort((a, b) => a - b);
  if (!x || !y) return 'ohne';
  if (x === 1) return y <= 4 ? '1x' + y : '1x5+';
  if (x === 2) return y <= 4 ? '2x' + y : '2x5+';
  return '3x3+';
}
function fAttrs(hay) {
  const form = FORMS.find(f => f[2].test(hay))[0];
  return { form, size: fSize(hay), feats: FEATS.filter(f => f[2].test(hay)).map(f => f[0]) };
}
function fCat(e, byK) {
  if (e.cat != null) return e.cat;
  for (const k of [e.k + 'b', e.k + 'a', e.k.replace(/[a-z]+$/, ''), ...variantsOf(e.k)]) { const o = byK.get(k); if (o && o.cat != null) return o.cat; }
  return null;
}
let fBoxCache = null, fBoxKey = '';
function fBoxList() {
  const idx = fBuild();
  if (fBoxCache && fBoxKey === fIndexKey) return fBoxCache;
  const byK = new Map(idx.map(e => [e.k, e])), B = S.locs.boxes || {}, out = [];
  for (const b in B) {
    const es = splitParts(B[b].parts).map(k => byK.get(k)).filter(Boolean); if (!es.length) continue;
    const e = es.find(x => x.img) || es[0];
    // Merkmale aus dem eigenen Namen zuerst (Deutsch), dann Rebrickable-Name
    const own = fNorm(B[b].name || ''), cat = fNorm(es.map(x => x.names.join(' ')).join(' ') + ' ' + (CAT.cats[es.map(x => fCat(x, byK)).find(c => c != null)] || ''));
    const a = fAttrs(own + ' ' + cat), a0 = own ? fAttrs(own) : null;
    if (a0 && a0.form !== 'sonst') a.form = a0.form;
    if (a0 && a0.size !== 'ohne') a.size = a0.size;
    out.push({ b, name: B[b].name || e.names[0] || e.p, nums: es.map(x => x.p).join(', '), img: e.img, sets: es.reduce((n, x) => n + x.sets, 0), ...a });
  }
  fBoxCache = out.sort((x, y) => boxSort(x.b, y.b)); fBoxKey = fIndexKey;
  return fBoxCache;
}
const FF = { form: '', size: '', feats: [] };
const fPass = (x, f) => (!f.form || x.form === f.form) && (!f.size || x.size === f.size) && f.feats.every(k => x.feats.includes(k));
function fFilterUI() {
  const all = fBoxList(), any = FF.form || FF.size || FF.feats.length;
  const count = over => all.filter(x => fPass(x, { ...FF, ...over })).length;
  // Knöpfe ohne Treffer verschwinden, sobald etwas gewählt ist – so bleibt es kurz
  const chip = (grp, k, label, n, on) => (!n && !on && any) ? '' : `<button class="fc${on ? ' on' : ''}" data-a="f-pick" data-g="${grp}" data-k="${k}">${esc(label)}<small>${fmt(n)}</small></button>`;
  let h = `<div class="fgrp fforms">${FORMS.map(([k, l]) => chip('form', k, l, count({ form: k }), FF.form === k)).join('')}</div>`;
  h += `<div class="fgrp fsizes">${SIZES.map(k => chip('size', k, k === 'ohne' ? 'ohne Maß' : k.replace('x', '×'), count({ size: k }), FF.size === k)).join('')}</div>`;
  if (any) h += `<div class="fgrp ffeats">${FEATS.map(([k, l]) => { const on = FF.feats.includes(k); return chip('feat', k, l, count({ feats: on ? FF.feats : [...FF.feats, k] }), on); }).join('')}</div>`;
  return h;
}
function fGallery() {
  const all = fBoxList();
  if (!all.length) return '<p class="empty">Noch keine Kästchenliste geladen (Mehr → Kästchenliste).</p>';
  const list = all.filter(x => fPass(x, FF)), any = FF.form || FF.size || FF.feats.length;
  return `<div class="seg fsum"><span><b>${fmt(list.length)}</b> ${list.length === 1 ? 'Kästchen' : 'Kästchen'}${any ? '' : ' – tippe Form und Größe an, dann Merkmale'}</span>${any ? '<button class="link" data-a="f-reset">Alles zurücksetzen</button>' : ''}</div><div class="ggrid">${fTiles(list)}</div>`;
}
// Kachel: eigenes Kästchenfoto groß (wenn unter „Kästchen prüfen“ geladen), Zeichnung klein in der Ecke
const fTiles = list => list.map(x => {
  const ph = typeof rvMain === 'function' && rvMain(x.b);
  const pic = ph ? `<img data-fph="${esc(ph.id)}" src="${esc(catImg(x.img))}" alt="" loading="lazy">${x.img ? `<img class="ref" src="${esc(catImg(x.img))}" alt="" loading="lazy">` : ''}` : img(catImg(x.img));
  return `<a class="gt" href="#box/${esc(x.b)}" title="${esc(x.nums)}"><span class="gpic">${pic}</span><span class="nr">${esc(x.b)}</span><small>${esc(x.name)}</small>${x.sets ? '<i class="gneed" title="von offenen Sets gesucht"></i>' : ''}</a>`;
}).join('');
function fFillPhotos() {
  document.querySelectorAll('img[data-fph]').forEach(async el => { try { const u = await rvPhotoURL(el.dataset.fph); if (u) { el.src = u; el.classList.add('own'); } } catch (e) {} });
}

function vFind() {
  const st = CAT.loading ? `<span id="catprog">${esc(CAT.loading)}</span>`
    : CAT.n ? `Katalog: ${fmt(CAT.n)} Teile, Stand ${new Date(CAT.at).toLocaleDateString('de-DE')} · <button class="link" data-a="f-load">aktualisieren</button>`
    : `<b>Teilekatalog noch nicht geladen.</b> Gesucht wird nur in deiner Kästchenliste. <button class="link" data-a="f-load">Jetzt laden</button> (mit WLAN, ca. 2 Min.)`;
  return `<div class="fsearch"><input id="findq" type="search" placeholder="z. B. 3069 oder fliese 1x2" value="${esc(findQ)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Teil suchen"></div>
    <div id="ffilter"${findQ.trim() ? ' hidden' : ''}>${fFilterUI()}</div>
    <div id="findres">${fResults()}</div><p class="mut fstat">${st}</p>${S.review && S.review.prepared ? '' : '<p class="mut fstat">Tipp: Mit deinen eigenen Kästchenfotos erkennt man die Kacheln schneller. Einmal mit WLAN unter <a href="#review">Kästchen prüfen</a> → Vorbereiten laden.</p>'}`;
}

/* ---------- Katalog laden (online, einmalig) ---------- */
async function catLoad() {
  if (CAT.loading) return;
  if (!navigator.onLine) { toast('Katalog laden geht nur mit Internet'); return; }
  if (!S.settings.key) { toast('Bitte zuerst den Rebrickable-Schlüssel unter Mehr → Verbindungen eintragen'); return; }
  const prog = t => { CAT.loading = t; const e = $('#catprog'); if (e) e.textContent = t; else if (route().v === 'find') render(); };
  try {
    prog('Lade Kategorien …');
    const cats = {}; for (const c of await apiAll('/part_categories/?page_size=1000')) cats[c.id] = c.name;
    const parts = []; let next = '/parts/?page_size=1000', page = 0, pages = '?';
    while (next) {
      await sleep(1100);
      const j = await api(next); page++; pages = Math.max(page, Math.ceil((j.count || 0) / 1000));
      for (const x of j.results || []) {
        if (x.print_of) continue;
        const bl = ((x.external_ids && x.external_ids.BrickLink) || []).filter(b => norm(b) !== norm(x.part_num)).join(',');
        const u = safeUrl(x.part_img_url);
        parts.push([x.part_num, x.name, x.part_cat_id, u.startsWith(IMG_PRE) ? u.slice(IMG_PRE.length) : u, bl]);
      }
      next = j.next; prog(`Katalog: Seite ${page} von ${pages} …`);
    }
    const at = new Date().toISOString();
    await idb.set('cat', { at, parts, cats });
    Object.assign(CAT, { parts, cats, at, n: parts.length }); fIndex = null;
    // Bilder der eigenen Teile für offline vorhalten (landen im Bild-Cache des Service Workers)
    const k = await fPrefetch(n => prog(`Bilder ${n} gespeichert …`));
    toast(`Katalog geladen: ${fmt(parts.length)} Teile, ${fmt(k)} Bilder offline`);
  } catch (e) { toast(e.message); }
  CAT.loading = false; if (route().v === 'find') render();
}

/* ---------- Bilder der eigenen Kästchen offline vorhalten ----------
   Neue Kästchen kommen laufend dazu, deshalb nicht nur beim Katalogladen, sondern bei jedem Start mit Netz
   die noch fehlenden Bilder holen. Sie landen im Bild-Cache des Service Workers (sw.js, Cache 'img'). */
let fPreAt = 0;
async function fPrefetch(onProg) {
  if (!navigator.onLine || !('caches' in window)) return 0;
  fPreAt = Date.now();
  const want = [...new Set(fBoxList().map(x => catImg(x.img)).filter(Boolean))];
  let c; try { c = await caches.open('img'); } catch (e) { return 0; }
  const todo = [];
  for (const u of want) { try { if (!(await c.match(u))) todo.push(u); } catch (e) { todo.push(u); } }
  let n = 0;
  const w = async () => { while (todo.length) { const u = todo.shift(); try { await fetch(u, { mode: 'no-cors' }); } catch (e) {} if (++n % 20 === 0 && onProg) onProg(n); } };
  await Promise.all([w(), w(), w(), w()]);
  return want.length;
}
addEventListener('online', () => setTimeout(() => fPrefetch(), 8000));

/* ---------- Ereignisse ---------- */
function fRefresh() { const f = $('#ffilter'), r = $('#findres'); if (f) f.innerHTML = fFilterUI(); if (r) r.innerHTML = fResults(); fFillPhotos(); }
document.addEventListener('input', ev => {
  if (ev.target.id !== 'findq') return;
  findQ = ev.target.value;
  clearTimeout(findT);
  findT = setTimeout(() => {
    const r = $('#findres'); if (r) r.innerHTML = fResults();
    const f = $('#ffilter'); if (f) f.hidden = !!findQ.trim();
    fFillPhotos();
  }, 120);
});
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'findq') { ev.preventDefault(); ev.target.blur(); } });
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-a^="f-"]'); if (!el) return;
  if (el.dataset.a === 'f-load') catLoad();
  if (el.dataset.a === 'f-reset') { FF.form = ''; FF.size = ''; FF.feats = []; fRefresh(); }
  if (el.dataset.a === 'f-pick') {
    const g = el.dataset.g, k = el.dataset.k;
    if (g === 'feat') FF.feats = FF.feats.includes(k) ? FF.feats.filter(x => x !== k) : [...FF.feats, k];
    else FF[g] = FF[g] === k ? '' : k;
    fRefresh();
  }
});
// erst nach app.js (idb, render) – alle Skripte stehen am Ende von <body>
addEventListener('DOMContentLoaded', () => catOpen().then(() => { if (route().v === 'find') render(); setTimeout(() => { if (Date.now() - fPreAt > 600e3) fPrefetch(); }, 8000); }));
