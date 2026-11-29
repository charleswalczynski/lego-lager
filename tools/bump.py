"""Version an EINER Stelle ändern: python3 tools/bump.py 3.6
Setzt VERSION in app.js, die ?v= an den Skripten in index.html, die Liste in sw.js
und erhöht den Cache-Namen im Service Worker. tests/run.py prüft, dass alles passt."""
import re, sys, pathlib
v = sys.argv[1]
root = pathlib.Path(__file__).resolve().parent.parent
a = root / 'app.js'; s = a.read_text()
s = re.sub(r"const VERSION = '[^']+';", f"const VERSION = '{v}';", s); a.write_text(s)
for f in ['index.html', 'sw.js']:
    p = root / f; t = p.read_text()
    t = re.sub(r"\.js\?v=[\d.]+", f".js?v={v}", t)
    if f == 'sw.js':
        t = re.sub(r"const V = 'v(\d+)';", lambda m: f"const V = 'v{int(m.group(1)) + 1}';", t)
    p.write_text(t)
print('Version', v)
