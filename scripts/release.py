#!/usr/bin/env python3
"""Build a source-only distribution. Never recurse through the project root."""
from pathlib import Path
import hashlib
import zipfile
import re

root = Path(__file__).resolve().parents[1]
names = ['README.md', 'roleplay.md', 'package.json', 'package-lock.json', 'Dockerfile', 'compose.yaml',
         '.gitignore', '.dockerignore', '.env.example', 'deploy.sh', 'local.sh', 'scripts/release.py']
for pattern in ('src/*.mjs','scripts/*.mjs','test/*.mjs','persona/*.md','web/*.html','web/*.js','web/*.css','web/features.png','docs/duet-speeds.html','docs/duet.gif'):
    names.extend(sorted(str(p.relative_to(root)) for p in root.glob(pattern)))
files = {}
for name in names:
    p = root / name
    if p.is_symlink() or not p.resolve().is_relative_to(root):
        raise SystemExit('Unsafe source entry')
    data = p.read_bytes()
    if re.search(rb'sk-[A-Za-z0-9_-]{25,}', data):
        raise SystemExit('Possible API key in '+name)
    files[name] = data
out = root / 'firefly-qq.zip'
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for name in files:
        z.write(root / name, 'firefly-qq/' + name)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None and len(z.namelist()) == len(files)
    assert all(z.read('firefly-qq/' + name) == data for name, data in files.items())
print(out.name, len(files), 'files', out.stat().st_size, 'bytes')
print('SHA256', hashlib.sha256(out.read_bytes()).hexdigest())
