"""End-to-End-Tests der App in einem Test-Browser (iPhone-Größe).
Netzwerk zu Google-Skript und Rebrickable wird nachgebildet – es werden keine echten Daten berührt.
Aufruf über: python3 tests/run.py"""
import asyncio, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/'
CHROME = '/usr/bin/google-chrome'

MOCK = r"""
window.__calls = []; window.__drive = [];
const of = window.fetch;
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
window.fetch = async (u, o) => {
  if (String(u).startsWith('https://script.google.com/')) {
    const p = JSON.parse(o.body); window.__calls.push(p.action + ':' + (p.box || (p.into && p.into.box) || (p.from && p.from + '>' + p.to) || p.label || ''));
    const R = x => new Response(JSON.stringify(x));
    if (window.__hang) return new Promise((_, rej) => o.signal && o.signal.addEventListener('abort', () => rej(new DOMException('abgebrochen', 'AbortError'))));
    if (window.__fail && window.__fail[p.action] > 0) { window.__fail[p.action]--; if (window.__failLock) return R({ ok: false, step: 'sperre', error: 'Tabelle ist gerade belegt.' }); throw new TypeError('Load failed'); }
    if (p.action === 'ping') return R({ ok: true, version: 5, spreadsheet: 'Test', filled: 2 });
    if (p.action === 'photos') return R({ ok: true, files: [{ id: 'p57', name: '57.JPG', size: 1, updated: '2026-01-01' }, { id: 'p123', name: '123.jpg', size: 1, updated: '2026-01-01' }, { id: 'p123b', name: '123_alt_x.jpg', size: 1, updated: '2026-01-02' }] });
    if (p.action === 'photo') { const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 20, 20); return R({ ok: true, id: p.id, name: p.id + '.jpg', mime: 'image/jpeg', data: c.toDataURL('image/jpeg').split(',')[1] }); }
    if (p.action === 'read') return R({ ok: true, rows: [['57', '4623', 'Platte 1x2 mit Arm', ''], ['147', '3001', 'Stein 2x4', ''], ['62', '', '', ''], ['70', '', '', '']] });
    if (p.action === 'write') return R({ ok: true, row: +p.box + 2, written: { box: p.box, parts: p.parts, name: p.name, note: p.note } });
    if (p.action === 'move') return R({ ok: true, rows: p.rows.map(r => ({ box: r.box, row: +r.box + 2, parts: r.parts, name: r.name, note: r.note })), photo: { renamed: [] } });
    if (p.action === 'merge') return R({ ok: true, row: 59, written: { box: p.into.box, parts: p.into.parts, name: p.into.name, note: p.into.note }, cleared: p.clear.map(c => c.box) });
    if (p.action === 'backup') { if (await sha(p.data) !== p.sha) return R({ ok: false, step: 'uebertragung', error: 'x' }); const f = { id: 'f' + window.__drive.length, name: 'S' + window.__drive.length + (p.label ? '_' + p.label : '') + '.json', data: p.data, date: new Date(Date.now() + window.__drive.length * 1000).toISOString() }; window.__drive.push(f); return R({ ok: true, name: f.name, sha: p.sha, size: p.data.length, url: 'u' }); }
    if (p.action === 'backups') return R({ ok: true, list: window.__drive.map(f => ({ id: f.id, name: f.name, size: f.data.length, date: f.date })).reverse() });
    if (p.action === 'restore') { const f = window.__drive.find(x => x.id === p.id); return R({ ok: true, name: f.name, data: f.data, sha: await sha(f.data) }); }
  }
  if (String(u).includes('/lego/parts/?part_nums=')) { const nums = decodeURIComponent(new URL(u).searchParams.get('part_nums')).split(','); return new Response(JSON.stringify({ results: nums.map(n => ({ part_num: n, part_img_url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })) })); }
  if (String(u).includes('/lego/part_categories/')) return new Response(JSON.stringify({ count: 2, next: null, results: [{ id: 11, name: 'Bricks' }, { id: 19, name: 'Tiles' }] }));
  if (String(u).includes('/lego/parts/?page_size=')) return new Response(JSON.stringify({ count: 4, next: null, results: [
    { part_num: '3001', name: 'Brick 2 x 4', part_cat_id: 11, part_img_url: 'https://cdn.rebrickable.com/media/parts/ldraw/4/3001.png', external_ids: { BrickLink: ['3001'] } },
    { part_num: '3069b', name: 'Tile 1 x 2 with Groove', part_cat_id: 19, part_img_url: null, external_ids: { BrickLink: ['3069b'] } },
    { part_num: '2432', name: 'Tile, Modified 1 x 2 with Bar Handle', part_cat_id: 19, part_img_url: null, external_ids: {} },
    { part_num: '3001pr0001', name: 'Brick 2 x 4 with Print', part_cat_id: 11, print_of: '3001', part_img_url: null, external_ids: {} }] }));
  if (String(u).includes('rebrickable') || String(u).includes('brickognize')) return new Response('{}', { status: 200 });
  return of(u, o);
};
"""

SEED = r"""() => {
  const T = new Date().toISOString();
  const mk = (num, name, added, items) => ({ num, name, year: 2000, img: '', added, bagged: false, items: items.map(([part, color, qty], k) => ({ id: part + '|' + k, kind: 'part', part, name: 'Teil ' + part, img: '', color, colorId: k, rgb: '05131D', bl: [], blColor: null, qty, found: 0, done: false })) });
  S.settings.scriptUrl = 'https://script.google.com/macros/s/TEST/exec'; S.settings.token = 't';
  S.sets = { '6086-1': mk('6086-1', 'Black Knight Castle', '2026-11-01', [['4623', 'Black', 4], ['3001', 'Red', 2]]), '6075-1': mk('6075-1', 'Yellow Castle', '2026-11-02', [['4623', 'Black', 2]]) };
  S.slots = {}; S.meta = { changes: 0, changedAt: null, lastBackup: null };
  S.scan = { items: {}, last: 0 };
  save('sets'); assignBags(); render();
}"""

fails = []
def check(name, cond, info=''):
    print(('  ok   ' if cond else '  FEHLER ') + name + ('' if cond else f'  ({info})'))
    if not cond: fails.append(name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script(MOCK)
        await pg.goto(URL + '#settings'); await pg.wait_for_timeout(500)
        ev = pg.evaluate; W = pg.wait_for_timeout
        go = lambda h: ev(f"location.hash='{h}'")

        await ev(SEED); await W(200)
        await pg.click('[data-a="locs"]'); await W(400)
        check('Kästchenliste über Skript geladen', await ev("S.locs.src === 'Skript' && S.locs.boxes['57'].parts === '4623'"))
        check('Beutelnummern vergeben', await ev("S.sets['6086-1'].bag === 'A1' && S.sets['6075-1'].bag === 'A2'"))

        # Abhaken, Rückgängig, Wiederholen
        await go('#set/6086-1'); await W(200)
        f = lambda: ev("S.sets['6086-1'].items.map(i => i.found).join(',')")
        await pg.locator('[data-a="inc"]').first.click(); await pg.locator('[data-a="inc"]').first.click(); await W(100)
        n2 = await f()
        await pg.click('#undo [data-a="undo"]'); await W(100); n1 = await f()
        await pg.click('#undo [data-a="redo"]'); await W(100); n3 = await f()
        check('Abhaken / Rückgängig / Wiederholen', n2 != n1 and n3 == n2, f'{n2} {n1} {n3}')
        check('Änderungszähler steigt', await ev('S.meta.changes > 0'))

        # Plätze und Kästchen-Ansicht
        await go('#set/6075-1'); await W(150); await pg.click('[data-a="p-auto"]'); await W(150)
        check('Set auf Platz gelegt', await ev("S.slots.P1 === '6075-1'"))
        await go('#box/57'); await W(200)
        txt = await pg.inner_text('main')
        check('Kästchen-Ansicht zeigt Platz P1', 'P1' in txt and 'Andere Sets ohne Platz' in txt, txt[:200])
        # Verteilen nach Farbe (Standard): eine Farbe, wohin, ein Knopf für alles
        check('Verteilen: Farbkarte und Platzzeile', await pg.locator('.stcard').count() == 1 and await pg.locator('.stl').count() == 1 and 'Alle 2 verteilt' in await pg.inner_text('.stbar'), await pg.inner_text('main'))
        await pg.click('[data-a="st-all"]'); await W(150)
        check('Verteilen: ganze Farbe auf einmal', await ev("S.sets['6075-1'].items[0].found === 2 && S.sets['6075-1'].items[0].done") and 'Alles verteilt' in await pg.inner_text('main'))
        await pg.click('.stephd [data-a="undo"]') if await pg.locator('.stephd [data-a="undo"]').count() else await pg.click('#undo [data-a="undo"]'); await W(150)
        check('Verteilen: Rückgängig', await ev("S.sets['6075-1'].items[0].found === 0 && !S.sets['6075-1'].items[0].done"))
        await pg.click('[data-a="st-mode"]'); await W(150)
        check('Umschalten auf Liste', await ev("S.settings.boxMode === 'list'") and await pg.locator('.stcard').count() == 0)
        await pg.locator('[data-a="inc"][data-s="6075-1"]').first.click(); await W(100)
        check('Abhaken in Kästchen-Ansicht', await ev("S.sets['6075-1'].items[0].found === 1"))

        # Plätze vorschlagen und Durchgang
        await go('#box'); await W(150)
        check('Knopf „Plätze vorschlagen“', await pg.locator('a[href="#plan"]').count() == 1)
        await go('#plan'); await W(150)
        txt = await pg.inner_text('main')
        check('Vorschlag mit Teilen und Kästchen', 'Black Knight Castle' in txt and 'Kästchen' in txt, txt[:300])
        await pg.click('[data-a="pl-all"]'); await W(100); await pg.click('.modal [data-m="1"]'); await W(300)
        check('Vorschlag übernommen', await ev("S.slots.P2 === '6086-1' && location.hash === '#wave'"), await ev('JSON.stringify(S.slots)'))
        txt = await pg.inner_text('main')
        check('Durchgang listet Kästchen 57 und 147', '57' in txt and '147' in txt, txt[:300])
        # Startbildschirm „Jetzt“
        await go(''); await W(150)
        check('Start ist „Jetzt“ mit nächstem Kästchen', await ev("document.body.dataset.v") == 'now' and (await pg.inner_text('.nowcard .nownr')).strip() == '57', await pg.inner_text('main'))
        await pg.click('.nowcard .btn.pri'); await W(200)
        check('Jetzt → Kästchen öffnen, zurück führt zu Jetzt', await ev("location.hash === '#box/57' && document.querySelector('#back').getAttribute('href') === '#now'"))
        await go('#box/57'); await W(150)
        await pg.click('[data-a="wv-done"]'); await W(300)
        check('Kästchen erledigt → nächstes', await ev("S.wave.done.includes('57') && location.hash === '#box/147'"), await ev('location.hash'))
        await go('#slot/P3'); await W(150)
        check('Freier Platz ohne Kandidaten', 'Alle offenen Sets' in await pg.inner_text('main'))
        await go('#settings'); await W(150)
        check('Standard 24 Plätze', await ev("SLOTS.length === 24"))
        await pg.fill('#pl-slots', '36'); await pg.dispatch_event('#pl-slots', 'change'); await W(100)
        check('Anzahl Plätze einstellbar', await ev("SLOTS.length === 36 && S.settings.plan.slots === 36"))
        await pg.fill('#pl-slots', '1'); await pg.dispatch_event('#pl-slots', 'change'); await W(100)
        check('Belegte Plätze nicht wegkürzen', await ev("SLOTS.length === 36"))
        await go('#box'); await W(100)
        check('36 Plätze angezeigt', await pg.locator('.slots .slot').count() == 36)
        await go('#settings'); await W(100); await pg.fill('#pl-slots', '24'); await pg.dispatch_event('#pl-slots', 'change'); await W(100)
        await ev("delete S.slots.P2; S.wave = { done: [], at: null }; save('slots'); save('wave')")

        # Sichern und Wiederherstellen
        await go('#settings'); await W(150)
        await pg.click('[data-a="b-save"]'); await W(100); await pg.click('.modal [data-m="1"]'); await W(500)
        check('Sicherung erstellt', await ev("window.__drive.length === 1 && S.meta.changes === 0"))
        await go('#set/6086-1'); await W(100); await pg.locator('[data-a="inc"]').first.click(); await W(100)
        await go('#settings'); await W(150); await pg.click('[data-a="b-list"]'); await W(300)
        await pg.click('[data-a="b-pick"]'); await W(300); await pg.click('.modal [data-m="1"]'); await W(800)
        check('Wiederherstellen (inkl. Sicherung davor)', await ev("window.__drive.length === 2 && S.sets['6086-1'].items[0].found === 2"), await ev("S.sets['6086-1'].items[0].found"))
        check('Plätze in Sicherung enthalten', await ev("S.slots.P1 === '6075-1'"))

        # Automatische Sicherung
        await ev("S.meta.changes = 3; S.meta.changedAt = new Date(Date.now() - 5*60e3).toISOString(); S.meta.lastBackup = null"); await ev('autoBackup()'); await W(600)
        check('Automatische Sicherung', await ev("S.meta.lastAuto && S.meta.lastAuto.ok && S.meta.changes === 0"))

        # Erfassen: Speichern ohne Rückfrage, danach zurück zur Liste
        await ev("""() => { const T = new Date().toISOString(); S.scan.items.a = { id: 'a', box: '70', created: T, status: 'bestaetigt', parts: '3040', name: 'x', note: '', confirmed: { at: T }, log: [], err: null }; }""")
        await go('#scan/a'); await W(200); await pg.click('[data-a="s-save"]'); await W(500)
        check('Speichern ohne Extra-Dialog, zurück zur Liste', await ev("S.scan.items.a.status === 'gespeichert' && location.hash === '#scan'"))
        # Speichern hängt: Zeitlimit mit klarer Meldung, automatischer zweiter Versuch
        check('Zeitlimit beim Skript', await ev("(async () => { window.__hang = true; try { await gs({ action: 'ping' }, { timeout: 300 }); return false; } catch (e) { return e.step === 'zeit' && e.unknown && /Keine Antwort nach/.test(e.message); } finally { window.__hang = false; } })()"))
        await ev("""() => { const T = new Date().toISOString(); window.__locsBak = JSON.stringify(S.locs); window.__calls = []; window.__fail = { write: 1 }; S.scan.items.r = { id: 'r', box: '62', created: T, status: 'bestaetigt', parts: '3005', name: 'Stein 1x1', note: '', confirmed: { at: T }, log: [], err: null }; S.locs.boxes['62'] = { parts: '', name: '', note: '' }; }""")
        await go('#scan/r'); await W(200); await pg.click('[data-a="s-save"]'); await W(600)
        check('Anzeige 2. Versuch', await ev("/2\\. Versuch/.test(document.querySelector('[data-a=\"s-save\"]')?.textContent || '')"), await ev("document.querySelector('[data-a=\"s-save\"]')?.textContent"))
        await W(3200)
        check('Netzfehler: automatisch nochmal, dann gespeichert', await ev("S.scan.items.r.status === 'gespeichert' && !S.scan.items.r.err && window.__calls.filter(c => c === 'write:62').length === 2"), await ev('window.__calls'))
        await ev("""() => { const T = new Date().toISOString(); window.__calls = []; window.__fail = { write: 3 }; window.__failLock = true; S.scan.items.q = { id: 'q', box: '70', created: T, status: 'bestaetigt', parts: '3024', name: 'Platte 1x1', note: '', confirmed: { at: T }, log: [], err: null }; S.locs.boxes['70'] = { parts: '', name: '', note: '' }; }""")
        await go('#scan/q'); await W(200); await pg.click('[data-a="s-save"]'); await W(9800)
        check('Tabelle dauerhaft belegt: 3 Versuche, dann Fehler mit Hinweis', await ev("S.scan.items.q.err && S.scan.items.q.err.step === 'sperre' && /Gleich nochmal/.test(S.scan.items.q.err.hint) && window.__calls.filter(c => c === 'write:70').length === 3"), await ev('JSON.stringify([S.scan.items.q.err, window.__calls])'))
        await ev("window.__fail = null; window.__failLock = false; S.locs = JSON.parse(window.__locsBak); delete S.scan.items.r; delete S.scan.items.q; save('locs'); save('scan')")
        # Duplikat vormerken
        await ev("""() => { const T = new Date().toISOString(); S.scan.items.b = { id: 'b', box: '62', created: T, status: 'erkannt', parts: '', name: '', note: '', cands: [], log: [], err: null }; }""")
        await go('#scan/b'); await W(200); await pg.fill('#dparts', '3001'); await pg.click('[data-a="s-confirm"]'); await W(150)
        await pg.click('.modal [data-m="2"]'); await W(200)
        check('Duplikat im Keller prüfen vorgemerkt', await ev("!!S.scan.items.b.check"))
        await go('#scan'); await W(150)
        check('Übersicht zeigt Prüf-Abschnitt', 'Im Keller prüfen' in await pg.inner_text('main'))
        # Zusammenführen
        await go('#scan/b'); await W(200); await pg.click('[data-a="s-merge"]'); await W(150); await pg.click('.modal [data-m="1"]'); await W(150)
        await pg.click('[data-a="s-save"]'); await W(500)
        check('Zusammenführen', await ev("S.scan.items.b.status === 'gespeichert' && S.locs.boxes['62'].parts === '' && window.__calls.some(c => c === 'merge:147')"), await ev('window.__calls'))

        # Teilevarianten: Set braucht 2444, Kästchen 194 hat nur 10247
        await W(300)
        v = await ev("""() => { S.locs.map['10247'] = ['194']; return locate({ part: '2444', bl: [] }); }""")
        check('Variante gefunden (2444 → Kästchen 194 über 10247)', v.get('boxes') == ['194'] and v.get('fuzzy') and v.get('via') == '10247', v)
        w = await ev("""() => partCheck({ id: 'z', box: '9' }, '2444')""")
        check('Duplikat-Warnung für Variante', any('Variante 10247' in x for x in w), w)
        ex = await ev("""() => locate({ part: '10247', bl: [] })""")
        check('Exakte Nummer ohne Varianten-Hinweis', not ex.get('fuzzy'), ex)

        # Bedruckte Teile: bleiben bei der Grundform, aber deutlich markiert
        pr = await ev("""() => { S.locs.map['98138'] = ['5']; return locate({ part: '98138pr0197', bl: [] }); }""")
        check('Bedrucktes Teil bei Grundform, markiert', pr.get('boxes') == ['5'] and pr.get('printed') and not pr.get('fuzzy'), pr)
        pe = await ev("""() => { S.locs.map['98138pr0197'] = ['77']; const r = locate({ part: '98138pr0197', bl: [] }); delete S.locs.map['98138pr0197']; return r; }""")
        check('Bedrucktes Teil selbst eingetragen → normal', pe.get('boxes') == ['77'] and not pe.get('printed'), pe)
        await ev("""() => { const s = S.sets['6086-1']; s.items.push({ part: '98138pr0197', name: 'Tile Round 1 x 1 with Bacteria Print', color: 'Trans-Clear', rgb: 'FCFCFC', qty: 1, found: 0, bl: [], img: '' }, { part: '98138', name: 'Tile Round 1 x 1', color: 'Trans-Clear', rgb: 'FCFCFC', qty: 2, found: 0, bl: [], img: '' }); }""")
        await go('#box/5'); await W(200); t5 = await ev("document.querySelector('main').textContent")
        check('Kästchen markiert bedruckt', 'bedruckt – genau aufs Bild schauen' in t5 and '98138pr0197' in t5, t5[-400:])
        await go('#set/6086-1'); await W(200); ts = await pg.inner_text('main')
        check('Set markiert bedruckt', 'bedruckt – genau aufs Bild schauen' in ts, ts[-300:])
        await ev("S.sets['6086-1'].items.splice(-2, 2); delete S.locs.map['98138']; render()")

        # Prüfen: Vorbereiten, Verdacht, falsch markieren, übernehmen
        await ev("""() => { S.settings.key = 'k'; S.locs.boxes['123'] = { parts: '3068', name: 'Fliese 2x2', note: '' }; S.locs.boxes['429'] = { parts: '3068b', name: 'Tile 2x2', note: '' }; }""")
        await go('#review'); await W(200)
        await pg.click('[data-a="v-prep"]'); await W(2500)
        check('Prüfen vorbereitet (Fotos + Referenzen)', await ev("S.review.prepared && S.review.prepared.photos === 3 && !!S.review.refs['3068']"), await ev('S.review.prepared'))
        txt = await pg.inner_text('main')
        check('Verdacht 123/429 gruppiert', '429' in txt and '123' in txt and 'Verdacht' in txt, txt[:300])
        check('Hauptfoto bevorzugt <Nr>.jpg', await ev("rvMain('123').id === 'p123'"))
        await pg.click('[data-a="v-bad"][data-b="123"]'); await W(150)
        await pg.fill('.rvnote[data-b="123"]', 'hat Noppen unten'); await W(100)
        await pg.click('[data-a="v-sync"]'); await W(150); await pg.click('.modal [data-m="1"]'); await W(600)
        check('Prüfergebnis als Notiz übernommen', await ev("S.locs.boxes['123'].note === 'Prüfung: falsch – hat Noppen unten' && !!S.review.res['123'].synced && window.__calls.includes('write:123')"), await ev("S.locs.boxes['123']"))

        # Neue Zeilen: +1 als Knopf, ✓ mit Rückfrage, Bild groß, Farbskala
        await go('#set/6086-1'); await W(200)
        before = await ev("S.sets['6086-1'].items[1].found")
        await pg.locator('.it2').nth(1).locator('.pinfo').click(); await W(100)
        check('Tippen auf die Zeile zählt nicht mehr', await ev("S.sets['6086-1'].items[1].found") == before)
        await pg.locator('[data-a="zoom"]').first.click(); await W(150)
        check('Bild groß anzeigen', await pg.locator('.mbox.zoom').count() == 1); await pg.click('.mbox.zoom [data-m="0"]'); await W(100)
        await ev("S.sets['6086-1'].items[1].found = 0; S.sets['6086-1'].items[1].done = false; render()"); await W(100)
        await pg.locator('.it2:has-text("3001") [data-a="done"]').click(); await W(150)
        check('✓ ohne Rückfrage: alle vorhanden', await pg.locator('.modal').count() == 0 and await ev("(() => { const t = S.sets['6086-1'].items[1]; return t.done && t.found === t.qty; })()"))
        await pg.click('#undo [data-a="undo"]'); await W(100)
        check('✓ rückgängig', await ev("S.sets['6086-1'].items[1].done === false && S.sets['6086-1'].items[1].found === 0"))
        async def longpress(loc):
            bb = await loc.bounding_box(); await pg.mouse.move(bb['x'] + 8, bb['y'] + 8); await pg.mouse.down(); await W(750); await pg.mouse.up(); await W(450)
        await longpress(pg.locator('.it2:has-text("3001") [data-a="done"]'))
        check('✓ lange drücken fragt nach', await pg.locator('.modal .cnt3').count() == 1 and await ev("S.sets['6086-1'].items[1].done === false"))
        await pg.click('.modal [data-m="0"]'); await W(100)
        check('Abbrechen lässt Zeile offen', await ev("S.sets['6086-1'].items[1].done === false"))
        await longpress(pg.locator('.it2:has-text("3001") [data-a="done"]'))
        await pg.click('.modal [data-m="plus"]'); await W(50)
        await pg.click('.modal [data-m="shop"]'); await W(100)
        check('✓ „Einkaufsliste“ mit Anzahl', await ev("(() => { const t = S.sets['6086-1'].items[1]; return t.done && t.found === 1 && missing(S.sets['6086-1']).includes(t); })()"), await ev("JSON.stringify(S.sets['6086-1'].items[1])"))
        await ev("S.sets['6086-1'].items[1].found = 0; S.sets['6086-1'].items[1].done = false; render()"); await W(100)
        await longpress(pg.locator('.it2:has-text("3001") [data-a="done"]'))
        await pg.click('.modal [data-m="plus"]'); await W(50); await pg.click('.modal [data-m="later"]'); await W(100)
        check('✓ „Rest später“ lässt Zeile offen', await ev("(() => { const t = S.sets['6086-1'].items[1]; return !t.done && t.found === 1; })()"))
        await ev("S.sets['6086-1'].items.forEach(t => { t.found = 0; t.done = false }); render()"); await W(100)
        await pg.click('details summary'); await W(100)
        await pg.click('[data-a="allhave"]'); await W(150)
        await pg.click('.modal [data-m="1"]'); await W(150)
        check('Ganzes Set vorhanden', await ev("status(S.sets['6086-1']) === 'komplett'"), await ev("status(S.sets['6086-1'])"))
        await pg.click('[data-a="undo"]'); await W(150)
        check('Ganzes Set rückgängig', await ev("S.sets['6086-1'].items.every(t => t.found === 0 && !t.done)"))
        await ev("S.sets['6086-1'].items[1].found = 0; S.sets['6086-1'].items[1].done = false; save('sets'); render()"); await W(100)
        fam = await ev("""() => [family('Tan','E4CD9E'), family('Dark Tan','958A73'), family('Reddish Brown','582A12'), family('Lime','BBE90B'), family('Light Bluish Gray','A0A5A9'), family('Trans-Clear','FCFCFC'), family('Dark Red','720E0F'), family('Bright Light Orange','F8BB3D')]""")
        check('Farbfamilien', fam == ['braun', 'braun', 'braun', 'gruen', 'grau', 'trans', 'rot', 'gelb'], fam)
        await ev("""() => { S.sets['6075-1'].items.push({ id: 'g1', kind: 'part', part: '3001', name: 'x', img: '', color: 'Lime', rgb: 'BBE90B', bl: [], qty: 1, found: 0, done: false }, { id: 'g2', kind: 'part', part: '3001', name: 'x', img: '', color: 'Green', rgb: '237841', bl: [], qty: 1, found: 0, done: false }); save('sets'); }""")
        await go('#set/6075-1'); await W(200)
        check('Farbskala in der Zeile', await pg.locator('.cscale i.on').count() >= 2)
        await go('#colors'); await W(150)
        check('Farbtafel', 'Grün' in await pg.inner_text('main'))

        # Etiketten: erst nach Rückfrage als gedruckt
        await ev("window.print = () => {}; for (const s of Object.values(S.sets)) s.printed = false; S.settings.label = ''; save('sets')")
        await go('#print'); await W(200)
        check('A6 voreingestellt', await pg.locator('.sheet.a6').count() >= 1)
        await pg.click('[data-a="print"]'); await W(300)
        check('kein Dialog über den Etiketten', await pg.locator('.modal').count() == 0)
        check('Drucken markiert alle', await ev("Object.values(S.sets).every(s => s.printed)"))
        check('Etiketten bleiben nach dem Tippen stehen', await pg.locator('.sheet').count() >= 1)
        await ev("render()"); await W(200)
        await pg.click('summary:has-text("Schon gedruckt")'); await W(100)
        await pg.click('[data-a="unprintlast"]'); await W(150)
        check('Letzten Druck zurücknehmen', await ev("Object.values(S.sets).every(s => !s.printed)"))

        # Lineal
        await go('#ruler'); await W(150); await pg.click('[data-a="r-cal"]'); await pg.click('[data-a="r-plus2"]'); await pg.click('[data-a="r-cal"]'); await W(100)
        check('Lineal kalibrieren', await ev('S.settings.pxmm > 6'))

        # Teil suchen (offline): Kästchenliste, Katalog, Synonyme, Varianten
        await ev("S.settings.key = 'k'; S.locs.map['3069b'] = ['406']; S.locs.boxes['406'] = { parts: '3069b', name: 'Fliese 1x2', note: '' }; S.locs.updated = 'x' + Date.now()")
        await go('#box'); await W(150); await pg.click('#t-find'); await W(200)
        check('Suche als eigener Tab', await ev("location.hash === '#find'"))
        await pg.fill('#findq', '4623'); await W(400)
        check('Suche nach Nummer zeigt Kästchen 57', '57' in await pg.inner_text('#findres') and await pg.locator('#findres .frow.own').count() >= 1, await pg.inner_text('#findres'))
        await pg.click('[data-a="f-load"]'); await W(2500)
        check('Katalog geladen, Drucke weggelassen', await ev("CAT.n === 3 && !CAT.parts.some(p => p[0] === '3001pr0001')"), await ev('CAT.n'))
        check('Katalog in IndexedDB gespeichert', await ev("idb.get('cat').then(c => c && c.parts.length === 3)"))
        await pg.fill('#findq', 'fliese 1x2 griff'); await W(400)
        t = await pg.inner_text('#findres')
        check('Deutsch → Englisch (fliese griff → 2432, nicht erfasst)', '2432' in t and 'Nicht in deinen Kästchen' in t, t[:300])
        await pg.fill('#findq', 'stein 2 x 4'); await W(400)
        t = await pg.inner_text('#findres')
        check('Maße normalisiert, eigenes Kästchen zuerst', t.find('3001') >= 0 and '147' in t, t[:300])
        await pg.fill('#findq', '3069'); await W(400)
        t = await pg.inner_text('#findres')
        check('Nummernanfang findet 3069b in Kästchen 406', '406' in t, t[:300])
        r = await ev("() => { CAT.parts.push(['2444', 'Plate, Modified 2 x 2 with Pin Hole', 14, '', '']); CAT.n++; S.locs.map['10247'] = ['194']; S.locs.updated = 'y' + Date.now(); const e = fSearch('2444')[0]; return e && e.nearL.map(x => x.via + ':' + x.boxes.join()); }")
        check('Variante als Hinweis (2444 → 10247 in 194)', r == ['10247:194'], r)
        await pg.fill('#findq', ''); await W(400)
        check('Ohne Suchbegriff: Tipp-Filter und Kacheln', await pg.locator('#ffilter .fforms .fc').count() == 6 and await pg.locator('#findres .gt').count() >= 3)
        a = await ev("() => [fAttrs(fNorm('Platte 1x2 mit Clip seitlich')), fAttrs(fNorm('Technic Liftarm dünn 1x6')), fAttrs(fNorm('Schräge 45° 2x1')), fAttrs(fNorm('Fliese rund 1x1'))]")
        check('Merkmale erkannt', [x['form'] for x in a] == ['platte', 'technic', 'schraege', 'fliese'] and a[0]['size'] == '1x2' and 'clip' in a[0]['feats'] and a[2]['size'] == '1x2' and 'rund' in a[3]['feats'], a)
        r = await ev("() => { CAT.parts.push(['3070b', 'Tile 1 x 1 with Groove', 19, 'ldraw/0/3070b.png', '']); CAT.n++; S.locs.boxes['8'] = { parts: '3070', name: 'Tile 1 x 1', note: '' }; S.locs.map['3070'] = ['8']; S.locs.updated = 'i' + Date.now(); const x = fBoxList().find(x => x.b === '8'); return x && x.img; }")
        check('Bild-Ersatz über Variante (3070 → 3070b)', r == 'ldraw/0/3070b.png', r)
        await pg.click('[data-a="f-pick"][data-g="form"][data-k="platte"]'); await W(150)
        t = await pg.inner_text('#findres')
        check('Form Platte filtert (57, 406 nicht)', '57' in t and '406' not in t, t[:200])
        await pg.click('[data-a="f-pick"][data-g="size"][data-k="1x2"]'); await W(150)
        check('Größe 1×2 dazu', await pg.locator('#findres .gt').count() >= 1 and await pg.locator('.fc.on').count() == 2)
        await pg.click('[data-a="f-reset"]'); await W(150)
        check('Zurücksetzen', await pg.locator('.fc.on').count() == 0)
        await pg.fill('#findq', '4623'); await W(400); await pg.locator('#findres .fhave a.nr').first.click(); await W(200)
        check('Zurück aus Kästchen führt zur Suche', await ev("document.querySelector('#back').getAttribute('href') === '#find'"))
        await go('#find'); await W(200)
        check('Suchbegriff bleibt erhalten', await pg.input_value('#findq') == '4623')
        # Kästchen umziehen: offline 147 → 70, später übernehmen
        await go('#settings'); await W(100); await pg.click('[data-a="locs"]'); await W(400)
        await pg.context.set_offline(True); await W(100)
        await go('#box/147'); await W(200)
        await pg.click('[data-a="m-ask"]'); await W(100); await pg.fill('#mvto', '70'); await W(50)
        check('Umzug: Ziel frei angezeigt', 'frei' in await pg.inner_text('#mvinfo'))
        await pg.click('.modal [data-m="1"]'); await W(100); await pg.click('.modal [data-m="1"]'); await W(300)
        check('Umzug offline sofort auf dem iPhone', await ev("location.hash === '#box/70' && S.locs.boxes['70'].parts === '3001' && S.locs.boxes['147'].parts === '' && locate({ part: '3001', bl: [] }).boxes.join() === '70' && S.moves.length === 1 && S.moves[0].status === 'offen'"), await ev('JSON.stringify([S.locs.boxes, S.moves])'))
        check('Umzug offline: noch nichts gesendet', not await ev("window.__calls.some(c => c.startsWith('move:'))"))
        check('Hinweis „noch nicht in der Tabelle“', 'noch nicht in der Tabelle' in await pg.inner_text('main'))
        await pg.context.set_offline(False); await W(100)
        await go('#settings'); await W(100); await pg.click('[data-a="locs"]'); await W(400)
        check('Kästchenliste neu laden behält offenen Umzug', await ev("S.locs.boxes['70'].parts === '3001' && S.locs.boxes['147'].parts === '' && S.moves[0].status === 'offen'"))
        await pg.click('[data-a="m-sync"]'); await W(400)
        check('Umzug übernommen', await ev("S.moves[0].status === 'fertig' && window.__calls.includes('move:147>70')"), await ev('window.__calls'))
        # Ziel belegt: Tauschen 57 ↔ 70 (online, geht direkt raus)
        await go('#box/57'); await W(200)
        await pg.click('[data-a="m-ask"]'); await W(100); await pg.fill('#mvto', '70'); await W(50)
        check('Umzug: Ziel belegt angezeigt', 'belegt' in await pg.inner_text('#mvinfo'))
        await pg.click('.modal [data-m="1"]'); await W(100); await pg.click('.modal [data-m="2"]'); await W(500)
        check('Tauschen', await ev("S.locs.boxes['57'].parts === '3001' && S.locs.boxes['70'].parts === '4623' && window.__calls.includes('move:57>70') && S.moves.every(m => m.status === 'fertig')"), await ev('JSON.stringify(S.locs.boxes)'))
        # Zusammenlegen offline und verwerfen
        await pg.context.set_offline(True); await W(100)
        await go('#box/57'); await W(200)
        await pg.click('[data-a="m-ask"]'); await W(100); await pg.fill('#mvto', '70'); await pg.click('.modal [data-m="1"]'); await W(100); await pg.click('.modal [data-m="1"]'); await W(300)
        check('Zusammenlegen', await ev("S.locs.boxes['70'].parts === '4623, 3001' && S.locs.boxes['57'].parts === '' && /zusammengelegt aus 57/.test(S.locs.boxes['70'].note)"), await ev("JSON.stringify(S.locs.boxes['70'])"))
        await pg.click('[data-a="m-drop"]'); await W(100); await pg.click('.modal [data-m="1"]'); await W(300)
        check('Verwerfen stellt alten Stand her', await ev("S.locs.boxes['57'].parts === '3001' && S.locs.boxes['70'].parts === '4623' && !S.moves.some(m => m.status !== 'fertig')"), await ev('JSON.stringify(S.locs.boxes)'))
        await pg.context.set_offline(False); await W(100)

        # Gesuchte Farben: nur Farben, die offene Sets brauchen; ähnliche markiert; Antippen filtert
        await ev("""() => { const mk = (c, rgb, q, k) => ({ id: '4623|x' + k, kind: 'part', part: '4623', name: 'Teil 4623', img: '', color: c, colorId: 90 + k, rgb, bl: [], blColor: null, qty: q, found: 0, done: false });
          S.sets['9999-1'] = { num: '9999-1', name: 'Farbtest', year: 2000, img: '', added: '2026-11-30', bagged: false, items: [mk('Dark Bluish Gray', '6C6E68', 3, 1), mk('Dark Gray', '6D6E5C', 2, 2), mk('Coral', 'FF698F', 1, 3), Object.assign(mk('Lime', 'BBE90B', 5, 4), { done: true })] };
          for (const s of Object.values(S.sets)) if (s.num !== '9999-1') s.items.forEach(i => { if (i.part === '4623') i.done = true; });
          S.slots = {}; save('sets'); save('slots'); render(); }""")
        await go('#box/70'); await W(200); await ev('render()'); await W(100)
        cards = await pg.locator('.cgrid .ccard').count()
        check('Gesuchte Farben: 3 Kacheln (erledigte Farbe fehlt)', cards == 3, cards)
        check('Ähnliche Farben markiert', await pg.locator('.ccard .clike').count() == 2)
        await pg.locator('.ccard[data-c="Coral"]').click(); await W(150)
        check('Antippen zeigt nur diese Farbe', await pg.locator('.it2').count() == 1 and await pg.locator('.ccard.sel').count() == 1)
        await pg.locator('.ccard[data-c="Coral"]').click(); await W(150)
        check('Nochmal antippen zeigt alle', await pg.locator('.it2').count() >= 3)
        await go('#set/9999-1'); await W(200)
        await pg.locator('[data-a="zoom"]').first.click(); await W(150)
        check('Großes Bild zeigt andere gesuchte Farben', 'Gesucht in 3 Farben' in await pg.inner_text('.modal'))
        await pg.click('.modal [data-m="0"]'); await W(100)

        # Selten: Teilenummer in keinem Set → Hinweis mit häufigerer Variante
        r = await ev("""() => { const bak = JSON.stringify(S.sets); const mk = n => ({ num: n, name: n, year: 2000, img: '', added: '2026-11-30', bagged: true, items: [{ id: '28802|0', kind: 'part', part: '28802', name: 'Bracket', img: '', color: 'Black', colorId: 0, rgb: '05131D', bl: [], blColor: null, qty: 2, found: 0, done: false }] });
          for (let i = 0; i < 12; i++) S.sets['t' + i] = mk('t' + i);
          S.locs.boxes['105'] = { parts: '2436', name: 'Winkel', note: '' }; S.locs.map['2436'] = ['105'];
          VAR.set('2436', VGROUPS.length); VAR.set('28802', VGROUPS.length); VGROUPS.push(['2436', '28802']);
          const w = rareWarnings('2436'), both = rareWarnings('2436, 28802'), ok = rareWarnings('28802'), list = rareBoxes();
          window.__setsBak = bak; return JSON.stringify({ w, both, ok, list }); }""")
        import json as _j; r = _j.loads(r)
        check('Selten: Hinweis mit Vorschlag', len(r['w']) == 1 and 'in keinem' in r['w'][0] and '28802 (12 Sets)' in r['w'][0], r)
        check('Selten: beide Nummern / häufige Nummer ohne Hinweis', r['both'] == [] and r['ok'] == [], r)
        check('Selten: Kästchen in Prüfliste', '105' in r['list'], r['list'])
        await ev("""() => { const T = new Date().toISOString(); S.scan.items.sx = { id: 'sx', box: '105', created: T, status: 'erkannt', parts: '2436', name: '', note: '', cands: [], log: [], err: null }; }""")
        await go('#scan/sx'); await W(200)
        await pg.click('[data-a="s-sug"]'); await W(150)
        check('Selten: Vorschlag übernehmen', await ev("S.scan.items.sx.parts === '28802' && !document.querySelector('[data-a=\"s-sug\"]')"), await ev('S.scan.items.sx.parts'))
        await go('#review'); await W(150); await pg.click('[data-a="v-f"][data-f="rare"]'); await W(150)
        check('Selten: Filter in „Kästchen prüfen“', 'in keinem deiner' in await pg.inner_text('#main'))
        await ev("() => { delete S.scan.items.sx; S.sets = JSON.parse(window.__setsBak); save('sets'); save('scan'); }")

        # Set-Liste sortieren und filtern (Fertigstellung, Teile, Thema)
        await ev("""() => { window.__setsBak2 = JSON.stringify(S.sets); const L = { 158: { n: 'Star Wars', p: null }, 171: { n: 'Ultimate Collector Series', p: 158 }, 577: { n: 'Minecraft', p: null } };
          S.sets = { '6086-1': S.sets['6086-1'], '6075-1': S.sets['6075-1'] }; S.slots = {}; S.settings.setTheme = ''; S.settings.setProg = 'all';
          const a = S.sets['6086-1'], b = S.sets['6075-1']; a.bagged = b.bagged = false; a.items.forEach(t => { t.found = 0; t.done = false; }); b.items.forEach(t => { t.found = 0; t.done = false; }); applyTheme(a, 171, L); applyTheme(b, 577, L);
          a.items[0].found = 4; a.items[0].done = true; a.items[1].found = 1; render(); }""")
        await go('#sets'); await W(150)
        check('Thema mit Hauptthema', await ev("S.sets['6086-1'].theme === 'Star Wars' && S.sets['6086-1'].subtheme === 'Ultimate Collector Series'"))
        check('Themen-Leiste', await pg.locator('[data-a="s-th"]').count() == 3)
        await pg.locator('[data-a="s-th"][data-t="Minecraft"]').click(); await W(120)
        check('Filter Thema', await pg.locator('a.card').count() == 1 and 'Yellow Castle' in await pg.inner_text('a.card'))
        await pg.locator('[data-a="s-th"][data-t="Minecraft"]').click(); await W(120)
        check('Thema nochmal antippen hebt Filter auf', await pg.locator('a.card').count() == 2)
        await pg.select_option('#ssort', 'partsAsc'); await W(120)
        check('Sortieren: wenigste Teile', 'Yellow Castle' in await pg.locator('a.card').first.inner_text())
        await pg.select_option('#ssort', 'pct'); await W(120)
        check('Sortieren: Fertigstellung mit %', '83 %' in await pg.locator('a.card').first.inner_text(), await pg.locator('a.card').first.inner_text())
        await pg.select_option('#sprog', 'almost'); await W(120)
        check('Filter fast fertig', await pg.locator('a.card').count() == 1)
        await pg.select_option('#sprog', 'open'); await W(120)
        check('Filter nicht begonnen', await pg.locator('a.card').count() == 1 and 'Yellow Castle' in await pg.inner_text('a.card'))
        await pg.select_option('#ssort', 'theme'); await pg.click('[data-a="s-reset"]'); await W(120)
        check('Nach Thema gruppiert, Filter zurückgesetzt', await pg.locator('#main h3.sec').count() == 2 and await ev("S.settings.setProg === 'all' && S.settings.setSort === 'theme'"))
        await pg.fill('#q', 'star wars'); await W(150)
        check('Suche findet Thema', await pg.locator('a.card').count() == 1)
        await pg.fill('#q', ''); await W(100)
        await ev("() => { S.settings.setSort = 'bag'; S.sets = JSON.parse(window.__setsBak2); save('settings'); save('sets'); render(); }")

        # Separat komplettieren: fällt aus den Platzvorschlägen
        await go('#separat/A1,a2,X9'); await W(150)
        check('Separat: Liste mit unbekannter Nummer', await pg.locator('.sepline').count() == 2 and 'X9' in await pg.inner_text('#main'))
        await pg.click('[data-a="sep-bulk"]'); await W(150)
        check('Separat: markiert', await ev("S.sets['6086-1'].separate === true && S.sets['6075-1'].separate === true"))
        check('Separat: nicht in Platzvorschlägen', await ev("planNeeds().every(x => !S.sets[x.id].separate)"))
        check('Separat: Filter in Set-Liste', await pg.locator('a.card').count() == 2 and await pg.locator('a.card .chip', has_text='separat').count() == 2)
        await go('#set/6086-1'); await W(150)
        check('Separat: kein „Auf freien Platz legen“', await pg.locator('[data-a="p-auto"]').count() == 0)
        await pg.click('summary'); await pg.click('[data-a="separate"]'); await W(150)
        check('Separat: zurücknehmen', await ev("!S.sets['6086-1'].separate"))
        await ev("() => { S.sets['6075-1'].separate = false; S.settings.setProg = 'all'; save('sets'); save('settings'); }")

        # Alle Ansichten rendern fehlerfrei
        for h in ['', '#now', '#sets', '#box', '#scan', '#shop', '#settings', '#print', '#slot/P2', '#ruler', '#review', '#colors', '#find', '#plan', '#wave']:
            await go(h); await W(120)
        check('Keine JavaScript-Fehler', not errs, errs[:3])
        await b.close()

asyncio.run(main())
print(f"\n{'ALLE TESTS BESTANDEN' if not fails else str(len(fails)) + ' FEHLGESCHLAGEN: ' + ', '.join(fails)}")
sys.exit(1 if fails else 0)
