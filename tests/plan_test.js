// Logik „Plätze vorschlagen“ (planSlots, rankSets) ohne Browser prüfen: node tests/plan_test.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { S: { settings: {} }, document: { addEventListener() {} }, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'plan.js'), 'utf8') + ';this.planSlots=planSlots;this.rankSets=rankSets;', ctx);
const { planSlots, rankSets } = ctx;
let fail = 0;
const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? 'ok   ' : 'FEHLER ') + name + (ok ? '' : `: ${JSON.stringify(a)} statt ${JSON.stringify(b)}`)); if (!ok) fail++; };
const set = (id, spec) => ({ id, items: Object.entries(spec).map(([b, n]) => ({ n, boxes: b.split('|') })) });

// A und B teilen sich Kästchen 1–3, C braucht dieselbe Teilezahl aus lauter anderen Kästchen
const needs = [set('A', { 1: 10, 2: 10, 3: 10 }), set('B', { 1: 8, 2: 8, 3: 8 }), set('C', { 7: 9, 8: 9, 9: 9 }), set('D', {})];
let r = planSlots(needs, { fixed: ['A'], free: 1, cap: 150, boxCost: 15 });
eq('gemeinsame Kästchen gewinnen', r.picks.map(e => e.id), ['B']);
eq('B kostet keine neuen Kästchen', [r.picks[0].newBoxes, r.picks[0].shared], [0, 3]);
r = planSlots(needs, { fixed: [], free: 4, cap: 150, boxCost: 15 });
eq('Reihenfolge ohne Plätze', r.picks.map(e => e.id), ['A', 'B', 'C']);
eq('Set ohne Kästchen-Teile wird nicht vorgeschlagen', r.picks.length, 3);
eq('Teile je Kästchen summiert', r.boxes['1'], 18);

// Obergrenze pro Platz: großes Set zählt nur bis cap, gemeinsame Kästchen zuerst
const big = [set('X', { 1: 10, 2: 10 }), set('BIG', { 1: 5, 20: 100, 21: 100, 22: 100 }), set('MID', { 1: 40, 2: 40, 3: 40 })];
r = planSlots(big, { fixed: ['X'], free: 1, cap: 80, boxCost: 15 });
eq('Obergrenze bremst Riesen-Set', r.picks[0].id, 'MID');
eq('Obergrenze eingehalten', r.picks[0].parts, 80);
const bigE = planSlots(big, { fixed: ['X'], free: 2, cap: 80, boxCost: 15 }).picks[1];
eq('gemeinsames Kästchen zuerst genommen', Object.keys(bigE.boxes)[0], '1');

// erledigte Kästchen zählen nicht mehr
r = planSlots(needs, { fixed: ['A'], free: 1, cap: 150, boxCost: 15, skip: ['1', '2', '3'] });
eq('erledigte Kästchen übersprungen', r.picks.map(e => e.id), ['C']);

// Teil in mehreren Kästchen: das schon offene nehmen
r = planSlots([set('A', { 5: 10 }), set('B', { '9|5': 6 })], { fixed: ['A'], free: 1, cap: 150, boxCost: 15 });
eq('mehrere Kästchen: offenes bevorzugt', Object.keys(r.picks[0].boxes), ['5']);

// Rangliste für einen freien Platz
eq('Rangliste', rankSets(needs, { fixed: ['A'], cap: 150, boxCost: 15 }).map(e => e.id), ['B', 'C', 'D']);

// Plätze-Anzahl wird nicht verdrahtet: free bestimmt die Zahl der Vorschläge
const many = Array.from({ length: 60 }, (_, i) => set('S' + i, { [i % 7]: 5 + i }));
eq('48 Plätze', planSlots(many, { fixed: [], free: 48, cap: 150, boxCost: 15 }).picks.length, 48);
process.exit(fail ? 1 : 0);
