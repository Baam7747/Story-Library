#!/usr/bin/env python3
"""Prepares a release: python3 release.py 1.12.0   (then commit and push to main)
Sets the version in js/app.js and sw.js, and writes the fingerprint of every app file into sw.js.
Run it after the last edit: phones refuse a version whose files don't match. "python3 release.py --check" only checks."""
import hashlib, json, re, sys

def shell(sw):
    return re.findall(r"'(\./[^']*)'", re.search(r"const SHELL = \[(.*?)\];", sw, re.S)[1])

def sums(sw):
    return {u: hashlib.sha256(open('index.html' if u == './' else u, 'rb').read()).hexdigest()[:16] for u in shell(sw)}

sw = open('sw.js').read()
if sys.argv[1:] == ['--check']:
    ver = re.search(r"story-library-v([\d.]+)", sw)[1]
    old = json.loads(re.search(r"const SUMS = (\{.*?\});", sw)[1])
    bad = [u for u, h in sums(sw).items() if old.get(u) != h]
    if f"APP_VERSION = '{ver}'" not in open('js/app.js').read(): bad.append('version differs between app.js and sw.js')
    print('OK ' + ver if not bad else 'NOT READY: ' + ', '.join(bad)); sys.exit(bool(bad))
v = sys.argv[1]; assert re.fullmatch(r"\d+\.\d+\.\d+", v), 'usage: release.py 1.2.3'
app = open('js/app.js').read()
open('js/app.js', 'w').write(re.sub(r"APP_VERSION = '[\d.]+'", f"APP_VERSION = '{v}'", app, count=1))
sw = re.sub(r"story-library-v[\d.]+", f"story-library-v{v}", sw, count=1)
sw = re.sub(r"const SUMS = \{.*?\};", lambda m: "const SUMS = " + json.dumps(sums(sw)) + ";", sw, count=1)
open('sw.js', 'w').write(sw); print('ready', v)
