# Lego-Projekt – Übergabe (Stand 30.11.2026)

Diese Datei fasst alles zusammen, was Claude im Projekt „lego“ wissen muss, damit niemand von vorn erklären muss. Die technischen Details stehen in `README.md` im selben Repo.

## Worum es geht
Charles (Mainz) hat eine sehr große Lego-Sammlung, geschätzt etwa 100.000 Teile im Keller. Ein großer Teil ist schon nach Teiletyp in nummerierte Kästchen vorsortiert. Ziel ist, daraus die ursprünglichen Sets zusammenzustellen. Jedes Set kommt in 3-l-Gefrierbeutel mit gedrucktem Etikett, nummeriert A1, A2, … Danach werden die Sets aufgeräumt, wieder aufgebaut, verschenkt oder verkauft. Es geht nicht um eine Investition und auch nicht um ein Nebengeschäft. Das Projekt soll entspannt laufen, über Wochen bis Monate, mit Pausen von bis zu einem Jahr.

- **Etwa 85 Sets** stehen in einer Rebrickable-Setliste (Export: 84 Zeilen; 76190-1 steht dort mit Anzahl 2. Ob er es wirklich doppelt hat, prüft er noch. Die App legt es bisher nur einmal an).
- **Keller ohne Internet** (kein Mobilfunk, kein WLAN). Erfassen und Sammeln laufen offline auf dem iPhone, Abgleich und Erkennung oben mit Netz.
- **Arbeitsgerät ist das iPhone.** Ein gemeinsamer Datenstand von Desktop und iPhone wurde besprochen und bewusst zurückgestellt: „Mir ist wichtiger, dass wir die App auf dem Handy besser machen.“

## Physische Organisation
| Nummern | Was |
|---|---|
| 1–300 | Kästchen in 10 Sortierkoffern à 30 |
| 301–318 | 2 Sortierkoffer mit je 9 großen Fächern |
| 400–499 | große Tüten / Sichtlagerkästen (Etiketten 400–439 gedruckt) |
| 500–699 | Gridfinity-Behälter (3D-gedruckt, Bambu Lab A1 im Keller, Druck per SD-Karte) |
| P1–P12 | Sammelplätze auf der Werkbank (50 cm tiefe Bretter), je ein Set |

Ablauf im Keller: eine Schublade bzw. ein Kästchen holen, in der App öffnen, Teile auf die Plätze P1–P12 verteilen. Ist ein Platz voll oder ein Set fertig, kommt alles in den Beutel. Danach wird der Platz freigegeben. Gekauft bzw. geplant: offene, stapelbare Sichtlagerkästen für die Tüten-Teile, damit der Boden frei wird.

## Wo was liegt
- **App:** https://charleswalczynski.github.io/lego-lager/ – PWA, Code im Repo `charleswalczynski/lego-lager` (GitHub Pages). Aktuell **Version 3.18**.
- **Google-Tabelle** „Lego-Lager – Kästchen erfassen“ (ID `1HekhfF-EKmACBOsQTrKQqGOHZBXGsLlwcpCUyETmbHQ`):
  - Blatt **Kästchen**: Spalten Nr, Teilenummer(n), Bezeichnung, Notiz. **Zeile = Kästchennummer + 2.**
  - Blatt **Protokoll**: jede Änderung. Korrekturen durch Claude stehen mit „(Claude)“ als Quelle drin: Zeit, Quelle, Kästchen, Zeile, alt, alt-Name, –, neu.
- **Apps Script v6:** an die Tabelle gebunden, als Web-App bereitgestellt, mit Token. Aktionen: ping, read, write, merge, move, backup, backups, restore, photos, photo. Vorlage `apps-script.gs`. Bei Änderungen: Code ersetzen → „Bereitstellungen verwalten“ → **Neue Version**.
- **Google Drive:** Ordner „Lego-Lager Sicherungen“ (automatische JSON-Sicherungen) und „Lego-Lager Fotos“ (`<Nr>.jpg` je Kästchen).
- **Rebrickable:** Teilelisten (eigener API-Schlüssel in der App). **Brickognize:** Teileerkennung per Foto.
- **Fortschritt der Sets** (gefunden, fertig, Beutel, Plätze, gedruckt) liegt **nur auf dem iPhone** und wird automatisch nach Drive gesichert.

## Was die App kann (v3.18)
- **Sets:** Liste, Set-Ansicht mit großem Teilebild (antippen = Zoom), Knöpfe **+1 / −1 / ✓**. Bei ✓ kommt eine Rückfrage, wenn noch Teile fehlen. Die Farbskala zeigt alle Töne derselben Farbfamilie hell→dunkel mit Position. Unter „Mehr → Farbtafel“ gibt es eine Übersicht aller Farben.
- **Suchen** (v3.17 eigener Tab mit Tipp-Filtern Form/Größe/Merkmale und Bildkacheln; Merkmale werden in find.js per Regeln aus den Namen abgeleitet): „Hab ich das Teil schon und wo?“ Suche nach Nummer/Name (deutsche Begriffe werden auf Rebrickable-Englisch abgebildet, 2 x 2 = 2x2), Treffer mit Bild und Kästchennummer, Varianten als Hinweis, Galerie aller belegten Kästchen nach Form. Teilekatalog einmal mit WLAN laden (IndexedDB 'cat'). Kamera offline: kommt in die native App (iOS Vision gegen Kästchenfotos, vorher Trefferquote messen).
- **Kästchen-Ansicht:** zeigt zu einem Kästchen, welche Sets auf den Plätzen etwas daraus brauchen. Darunter zugeklappt „Andere Sets ohne Platz“: offene Sets ohne Platz, die ebenfalls etwas aus dem Kästchen brauchen.
- **Erfassen** (offline): Kästchennummer + Foto → oben erkennen → Teilenummer bestätigen → in die Tabelle speichern. Danach geht es automatisch zurück zur Liste. Bei Duplikatverdacht (gleiche Nummer oder Rebrickable-Variante in einem anderen Kästchen): „Im Keller prüfen“ vormerken oder „Zusammengeführt in Kästchen …“.
- **Plätze vorschlagen** (plan.js): Tab Kästchen → „Plätze vorschlagen“. Bewertung je Set: Teile, die es aus Kästchen holen kann (höchstens „Teile pro Platz“, Standard 150, Plätze Standard 24), minus „Aufwand pro Kästchen“ (Standard 15 Teile) je Kästchen, das kein anderes Set auf den Plätzen braucht. Gierige Auswahl Platz für Platz, so landen Sets mit gemeinsamen Kästchen zusammen. **Durchgang:** alle Kästchen der Platz-Sets in Nummernfolge, mit „Kästchen fertig → weiter mit …“; erledigte Kästchen zählen für neue Vorschläge nicht mehr. Freier Platz zeigt die Sets nach Bewertung sortiert. Anzahl Plätze, Teile pro Platz und Aufwand unter „Mehr“ einstellbar. `planSlots()`/`rankSets()` sind reine Logik (für die native App), Tests in `tests/plan_test.js`.
- **Kästchen umziehen** (v3.15): Kästchen → „Umziehen“ → neue Nummer; Ziel belegt → Zusammenlegen oder Tauschen. Offline möglich (Warteschlange, „Übernehmen“ oben). Skript-Aktion `move` prüft beide Zeilen, schreibt alles oder nichts, protokolliert und benennt Fotos um (frühere Fotos eines leeren Ziels → `frueher_<Nr>_…`).
- **Kästchen prüfen** (Mehr): Fotos ähnlicher Kästchen nebeneinander, um Fehlzuordnungen zu finden. Filter **Selten**: Teilenummern, die in keinem/kaum einem deiner Sets vorkommen, mit häufigerer Variante als Vorschlag (v3.24).
- **Lineal** für Längen (kalibriert mit einem 1×4-Stein), **Undo/Redo**, **Einkaufsliste** (fehlende Teile, CSV-Export).
- **Etiketten:** A6 (4 pro A4) als Voreinstellung, A5 (2 pro A4) wählbar. Beim Tippen auf „Drucken“ werden die Sets als gedruckt markiert. Zurücksetzen geht unter „Schon gedruckt – zurücksetzen“, entweder „Letzten Druck zurücknehmen“ oder je Set „Nochmal“. Auf dem iPhone darf zwischen Tippen und `window.print()` nichts Asynchrones passieren, sonst erscheint keine Druckvorschau. Dialoge sind beim Druck ausgeblendet.
- **Varianten:** `variants.json` (aus Rebrickable part_relationships M/A) dient nur als Hinweis. Falsche Paare, die beim Sortieren klar verschieden sind, stehen in `tools/not_same.txt` (bisher 3941 glatt vs. 92947 gerillt).

## Arbeitsweise und Wünsche von Charles
- Alles auf Deutsch, kurz und handytauglich.
- **Jeden Schritt bestätigen lassen.** Nichts automatisch absenden, außer der gewünschten Auto-Sicherung.
- Teileidentifikationen **kritisch gegenprüfen**: Jeder früh vermiedene Fehler spart später Zeit.
- Keine öffentliche Sichtbarkeit (Seite hat `noindex`). Keine GitHub-Action, die selbst ins Repo schreibt (wurde abgelehnt). Kein Force-Push.
- Er schickt Duplikatfälle als Foto mit der Kästchennummer in Grün. Claude prüft dann:
  1. Steht in der Tabelle die falsche Teilenummer? Dann Tabelle korrigieren und eine Protokollzeile anhängen.
  2. Ist es ein falsches Rebrickable-Variantenpaar? Dann in `tools/not_same.txt` eintragen und das Paar aus `variants.json` entfernen.
  3. Danach muss er in der App die Kästchenliste neu laden.

### Bisherige Korrekturen in der Tabelle (30.11.2026)
| Kästchen | vorher | jetzt |
|---|---|---|
| 123 | 3068 Fliese 2x2 | 11203 Fliese 2x2 invers (Noppen unten) |
| 168 | 3700 Technic-Stein 1x2 mit Loch | 86876 Stein 1x2 mit 1 Noppe seitlich (hohl) |
| 74 | 3666 Platte 1x6 | 78329 Platte 1x5 |

Danach eingetragen: 429 = 3068, 425 = 3941, 411 = 3700. 403 soll 3666 (Platte 1x6) bekommen.

## Offene Punkte
- **5 weitere Duplikatfälle:** Charles macht noch Fotos.
- **76190-1 doppelt?** Wenn ja, soll die App es als zwei getrennte Sets anlegen (76190-1 und 76190-1 #2, jedes mit eigenem Beutel). Die andere Möglichkeit wäre ein Set mit doppelten Mengen.
- **Etikettendrucker:** Er überlegt, einen zu kaufen.
  - Brother QL-820NWBc (AirPrint, 62 mm): direkt aus der App druckbar.
  - Niimbot B1 / Olympia P22 / Dymo LetraTag 100H: nur App oder Tastatur, gut für Kästchennummern.
  - Wenn es der Brother wird, ein Etikettenformat „62-mm-Rolle“ einbauen.
- **Zurückgestellt:** gemeinsamer Datenstand Desktop/iPhone; Link zu Bauanleitungen; native Swift-App (Entscheidung: bei der Web-App bleiben).

## Für Claude: technischer Einstieg
- Repo klonen (`charleswalczynski/lego-lager`). Vanilla JS ohne Build. Skripte laden in der Reihenfolge scan.js, backup.js, review.js, app.js mit `?v=VERSION` und teilen sich den globalen Scope.
- Nach jeder Änderung: `python3 tools/bump.py X.Y` (Version überall), `python3 tests/run.py` (Syntax, Skript-Logik, Playwright-End-to-end). Dann committen und auf `main` pushen. GitHub Pages veröffentlicht automatisch.
- Gridfinity-Dateien: `gridfinity/gen.py` (Behälter, Grundplatten, Etiketten), `gridfinity/stack.py` (Sichtkasten 2×3).
