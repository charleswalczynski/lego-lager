// Prüft die Logik des Google-Skripts (apps-script.gs) gegen eine nachgebaute Tabelle.
const fs = require('fs'), path = require('path'), assert = require('assert');
const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script.gs'), 'utf8').replace("'__TOKEN__'", "'T'");
let rows, logs;
function reset() {
  rows = [['Nr', 'Teile', 'Name', 'Notiz'], ['Beispiel', '', '', ''], ['57', '4623', 'Platte', ''], ['62', '', '', ''], ['147', '3001', 'Stein 2x4', ''], ['301', '85984', 'Schräge', 'x']];
  logs = [];
}
const range = (r, c, nr, nc) => ({ setNumberFormat() { return this; }, setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { rows[r - 1 + i][c - 1 + j] = x; })); return this; }, getDisplayValues() { return rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc).map(v => String(v ?? ''))); } });
global.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getName: () => 'Test', getSheetByName: n => n === 'Kästchen' ? { getLastRow: () => rows.length, getRange: range } : { getLastRow: () => 1, getRange: () => ({ setNumberFormat() { return this; }, setValues(v) { logs.push(v[0]); } }) }, insertSheet: () => {} }), flush() {} };
global.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
global.ContentService = { createTextOutput: t => ({ setMimeType() { return JSON.parse(t); } }), MimeType: { JSON: 1 } };
global.Utilities = { formatDate: () => '2026' };
eval(code);
const call = p => doPost({ postData: { contents: JSON.stringify({ token: 'T', ...p }) } });

reset();
assert.strictEqual(call({ action: 'ping', token: 'falsch' }).ok, false, 'falscher Schlüssel muss scheitern');
assert.strictEqual(call({ action: 'ping' }).version >= 4, true, 'Skriptversion');
// Schreiben in freies Kästchen
let r = call({ action: 'write', box: '62', parts: '3040', name: 'Schräge', note: '', expect: '' });
assert.ok(r.ok && rows[3][1] === '3040', 'write');
// Konflikt
r = call({ action: 'write', box: '57', parts: '9999', name: 'x', note: '', expect: 'falsch' });
assert.strictEqual(r.step, 'konflikt');
assert.strictEqual(rows[2][1], '4623', 'bei Konflikt nichts schreiben');
// Wiederholung derselben Speicherung ist kein Fehler
r = call({ action: 'write', box: '62', parts: '3040', name: 'Schräge', note: '', expect: '' });
assert.ok(r.ok && r.already, 'idempotent');
// Zusammenführen
reset();
r = call({ action: 'merge', into: { box: '57', parts: '4623', name: 'Platte', note: 'zusammengelegt aus 62, 147', expect: '4623' }, clear: [{ box: '62', expect: '' }, { box: '147', expect: '3001' }] });
assert.ok(r.ok, 'merge ok');
assert.deepStrictEqual(rows.slice(2, 5).map(x => x[1]), ['4623', '', ''], 'merge Ergebnis');
assert.ok(call({ action: 'merge', into: { box: '57', parts: '4623', name: 'Platte', note: 'zusammengelegt aus 62, 147', expect: '4623' }, clear: [{ box: '62', expect: '' }, { box: '147', expect: '3001' }] }).already, 'merge idempotent');
reset();
r = call({ action: 'merge', into: { box: '62', parts: '4623', name: 'P', note: '', expect: '' }, clear: [{ box: '57', expect: 'falsch' }] });
assert.strictEqual(r.step, 'konflikt'); assert.strictEqual(rows[3][1], '', 'merge Konflikt ändert nichts');
assert.strictEqual(call({ action: 'merge', into: { box: '999', parts: '1' }, clear: [] }).ok, false, 'unbekanntes Kästchen');
console.log('Skript-Tests: alle bestanden');
