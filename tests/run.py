"""Alle Tests: python3 tests/run.py
1. Versionsnummern stimmen überall überein
2. JavaScript ist syntaktisch gültig
3. Logik des Google-Skripts (Node)
4. App end-to-end im Test-Browser"""
import re, subprocess, sys, pathlib, time, http.server, threading, functools
root = pathlib.Path(__file__).resolve().parent.parent
ok = True
def step(name, cond, info=''):
    global ok
    print(('ok   ' if cond else 'FEHLER ') + name + ('' if cond else f': {info}'))
    ok &= bool(cond)

app = (root / 'app.js').read_text(); idx = (root / 'index.html').read_text(); sw = (root / 'sw.js').read_text()
v = re.search(r"const VERSION = '([^']+)'", app).group(1)
vs = set(re.findall(r"\.js\?v=([\d.]+)", idx)) | set(re.findall(r"\.js\?v=([\d.]+)", sw))
step(f'Version {v} überall gleich', vs == {v}, vs)
for f in ['app.js', 'scan.js', 'backup.js', 'review.js', 'find.js', 'move.js', 'plan.js', 'sw.js']:
    r = subprocess.run(['node', '--check', str(root / f)], capture_output=True, text=True)
    step(f'Syntax {f}', r.returncode == 0, r.stderr[:200])
r = subprocess.run(['node', str(root / 'tests' / 'script_test.js')], capture_output=True, text=True)
step('Google-Skript', r.returncode == 0, (r.stdout + r.stderr)[-400:])
r = subprocess.run(['node', str(root / 'tests' / 'plan_test.js')], capture_output=True, text=True)
step('Plätze vorschlagen (Logik)', r.returncode == 0, (r.stdout + r.stderr)[-400:])

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
r = subprocess.run([sys.executable, str(root / 'tests' / 'app_test.py'), f'http://127.0.0.1:{srv.server_port}/'], capture_output=True, text=True, timeout=300)
print(r.stdout.strip())
step('App end-to-end', r.returncode == 0, r.stderr[-400:])
srv.shutdown()
print('\nGESAMT:', 'BESTANDEN' if ok else 'FEHLGESCHLAGEN')
sys.exit(0 if ok else 1)
