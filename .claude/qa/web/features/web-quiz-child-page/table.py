#!/usr/bin/env python3
"""Regenerate the TABLE in ../web-quiz-child-page.cjs from the spec (id + title per @WQnnn scenario — and the @Tnnn ones moved in from training.feature — spec order).
--check: write nothing; exit 1 (and name the first row that differs) when the TABLE is not what the spec makes."""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..', '..'))
spec = open(os.path.join(ROOT, 'tests/features/web/web-quiz-child-page.feature'), encoding='utf-8').read().split('\n')
rows, tag = [], None
for l in spec:
    m = re.match(r'\s*@(WQ\d+|T\d+)\b', l)
    if m: tag = m.group(1); continue
    m = re.match(r'\s*(?:Scenario Outline|Scenario):\s*(.*)', l)
    if m and tag: rows.append((tag, m.group(1).strip())); tag = None
p = os.path.join(HERE, '..', 'web-quiz-child-page.cjs')
s = open(p, encoding='utf-8').read()
table = 'const TABLE = [\n' + '\n'.join("  { id: '%s', title: %s }," % (t, "'" + ti.replace('\\', '\\\\').replace("'", "\\'") + "'") for t, ti in rows) + '\n];'
new = re.sub(r'const TABLE = \[\n.*?\n\];', lambda _: table, s, count=1, flags=re.S)
if '--check' in sys.argv:
    if new != s:
        a, b = s.split('\n'), new.split('\n')
        i = next((k for k in range(min(len(a), len(b))) if a[k] != b[k]), min(len(a), len(b)))
        print('TABLE differs from the spec at line %d: have %r, the spec makes %r' % (i + 1, a[i] if i < len(a) else None, b[i] if i < len(b) else None))
        sys.exit(1)
    print(len(rows), 'rows, TABLE matches the spec'); sys.exit(0)
open(p, 'w', encoding='utf-8').write(new)
print(len(rows), 'rows')
