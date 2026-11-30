# Lego-Lager

Gesamtüberblick über das Projekt (Ziel, Ablauf, offene Punkte): siehe `PROJEKT.md`.

Web-App fürs iPhone, mit der eine große, nach Teiletyp sortierte Lego-Sammlung wieder zu Sets zusammengestellt wird – offline im Keller, mit Abgleich über eine Google-Tabelle.

App: https://charleswalczynski.github.io/lego-lager/ (auf dem iPhone in Safari öffnen → Teilen → „Zum Home-Bildschirm“)

---

## Wie alles zusammenhängt

| Was | Wo es liegt | Bemerkung |
|---|---|---|
| **Kästchen → Teilenummer** | Google-Tabelle „Lego-Lager – Kästchen erfassen“, Blatt **Kästchen** (Spalten Nr, Teile, Name, Notiz) | Zeile = Kästchennummer + 2. Nummern: 1–300 Sortierboxen, 301–318 große Fächer, 400–499 Tüten, 500–699 Gridfinity |
| **Änderungsprotokoll** | dieselbe Tabelle, Blatt **Protokoll** | jede Schreibaktion mit vorher/nachher |
| **Sets und Fortschritt** (gefunden, erledigt, Beutelnummern A1…, Plätze P1–P12) | nur auf dem iPhone (Gerätespeicher der App) | Sicherung siehe unten |
| **Sicherungen** | Google Drive, Ordner **Lego-Lager Sicherungen** (JSON) | automatisch, sobald die App online offen ist; die 30 neuesten automatischen bleiben, ältere eine pro Tag |
| **Fotos der Kästchen** | Google Drive, Ordner **Lego-Lager Fotos** (`<Nr>.jpg`) | beim Speichern aus „Erfassen“ |
| **Teilelisten der Sets** | Rebrickable (API, eigener Schlüssel) | werden beim Anlegen eines Sets geladen und auf dem iPhone gespeichert |
| **Teileerkennung** | Brickognize (kostenlos, ohne Schlüssel) | nur auf Tippen |
| **Code** | dieses Repo, veröffentlicht über GitHub Pages | |
| **Gridfinity-Druckdateien** | `gridfinity/gen.py` erzeugt sie (Python, `manifold3d`, `trimesh`) | Raster 42 mm, Höheneinheit 7 mm |

### Verbindung App ↔ Tabelle
Die App spricht mit der Tabelle über ein **Google Apps Script** (Vorlage: `apps-script.gs`, ohne Schlüssel). Es ist an die Tabelle gebunden und als Web-App bereitgestellt. In der App unter **Mehr → Verbindungen** stehen Skript-URL (endet auf `/exec`) und Skript-Schlüssel. Der Schlüssel steht in der eigenen Kopie des Skripts in der Zeile `const TOKEN = '…'`.

Das Skript prüft vor jedem Schreiben, ob die Zeile noch so aussieht wie erwartet (sonst „Konflikt“), liest nach dem Schreiben zurück und protokolliert. Doppeltes Speichern ist harmlos.

---

## Nach einer Pause wieder einsteigen

1. **App öffnen** (online). Unter **Mehr** unten stehen App- und Skriptversion. Erscheint „Skript veraltet“, siehe *Skript aktualisieren*.
2. **Mehr → Kästchenliste → Jetzt laden.**
3. Sind die Sets nicht (mehr) auf dem iPhone: **Mehr → Wiederherstellen …** → neueste Sicherung wählen → danach **Bilder aller Sets laden** (mit WLAN).
4. Fehlt die Verbindung (neues iPhone): in **Mehr → Verbindungen** eintragen
   - Rebrickable-Schlüssel: rebrickable.com → Profil → Settings → API
   - Skript-URL: Tabelle → Erweiterungen → Apps Script → Bereitstellen → Bereitstellungen verwalten → URL kopieren
   - Skript-Schlüssel: im Skript-Editor die Zeile `const TOKEN`
   - dann **Verbindung testen**

## Skript aktualisieren
1. Tabelle → Erweiterungen → Apps Script → gesamten Code ersetzen (Vorlage `apps-script.gs`, `__TOKEN__` durch den bisherigen Schlüssel ersetzen) → Speichern.
2. Bereitstellen → **Bereitstellungen verwalten** → Stift → Version **„Neue Version“** → Bereitstellen. Die URL bleibt gleich.

---

## Ablauf in der App (Kurzfassung)
- **Erfassen** (Keller, offline): Kästchennummer + Foto → oben mit Internet: Erkennen → Bestätigen → In Tabelle speichern. Duplikat-Verdacht: „Im Keller prüfen – vormerken“ oder „Zusammengeführt in anderes Kästchen …“. Längen mit dem **Lineal** messen (einmal mit einem 1×4-Stein kalibrieren).
- **Selten-Hinweis** (ab 10 Sets): Kommt eine Teilenummer in keinem deiner Sets vor (oder kaum, während eine Variante häufig vorkommt), warnt Erfassen gelb und bietet „X statt Y“ / „beide“ an. Unter „Kästchen prüfen“ listet der Filter **Selten** alle betroffenen Kästchen. Logik ohne DOM in `review.js` (`setUse`), für die native App übertragbar.
- **Kästchen umziehen** (auch offline): Kästchen öffnen → **Umziehen** → neue Nummer. Ziel frei: Umzug, altes Kästchen wird frei. Ziel belegt: **Zusammenlegen** oder **Tauschen**. Gilt sofort auf dem iPhone; die Tabelle (beide Zeilen, Protokoll, Fotos `<Nr>.jpg` umbenannt) wird direkt mit geändert, offline später über **Übernehmen**. Braucht Skript v6.
- **Plätze P1–P12**: Sammelkästchen vor dir, je ein Set. Tab **Kästchen** → Platz antippen → Set wählen.
- **Suchen** (eigener Tab, offline): Form, Größe und Merkmale antippen → Bildkacheln der passenden Kästchen (eigenes Foto, wenn unter „Kästchen prüfen“ vorbereitet). Alternativ Nummer oder Name tippen → „Hast du in Kästchen X“, sonst ähnliche Varianten oder „nicht in deinen Kästchen“. Einmal mit WLAN „Teilekatalog laden“ (Rebrickable, alle Teile ohne Drucke, ca. 2 Min.; Bilder der eigenen Teile werden offline gespeichert).
- **Jetzt** (erster Tab, Startbildschirm): zeigt groß das nächste Kästchen im Durchgang, Fortschritt und was danach kommt; ohne belegte Plätze den Knopf „Plätze vorschlagen“.
- **Kästchen-Ansicht**: Schublade holen, Nummer öffnen, **Farbe für Farbe verteilen**: oben die Farbe (Bild, Farbfeld, Anzahl), darunter „Wohin“ mit Platz und Stückzahl, unten ein Knopf „Alle N verteilt ✓“ → nächste Farbe (‹ / › blättern, Farbpunkte springen, ↶ Rückgängig). „Alle Zeilen als Liste“ schaltet auf die alte Ansicht mit +1 / −1 / ✓.
- **✓** heißt „alle vorhanden“ (ohne Rückfrage, Rückgängig unten). **✓ lange drücken**: Anzahl einstellen, Rest auf die Einkaufsliste oder später suchen. Die Einkaufsliste liegt jetzt unter **Mehr**.
- Platz voll oder Set fertig: in den Beutel kippen → Platz freigeben. Fertiges Set: „Als eingebeutelt markieren“.

---

## Entwicklung
- Reine Web-App ohne Build: `index.html`, `app.js` (Sets, Navigation, Einstellungen), `scan.js` (Erfassen, Skript-Aufrufe), `backup.js` (Kästchen, Plätze, Lineal, Sicherung), `review.js` (Kästchen prüfen), `move.js` (Kästchen umziehen, offline mit Warteschlange), `find.js` (Teil suchen, Teilekatalog; Suchlogik ohne DOM, für die native App übertragbar), `sw.js` (Offline-Cache).
- **Version ändern**: `python3 tools/bump.py 3.7` (setzt alle Stellen auf einmal).
- **Tests**: `python3 tests/run.py` – prüft Versionen, Syntax, die Skript-Logik (Node) und die App end-to-end in einem Test-Browser mit nachgebildetem Netzwerk. Braucht Node, Python mit `playwright` und Chrome.
- Daten bleiben kompatibel: Sicherungen sind JSON mit `app: "lego-lager"`, `sets`, `slots`.
