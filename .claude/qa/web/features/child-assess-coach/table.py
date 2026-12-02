#!/usr/bin/env python3
"""Regenerate the TABLE in ../<feature>.cjs from its spec (id + title per @CTnnn scenario, spec order).
Usage: python3 table.py [child-assess-engine|child-assess-coach]   (default: this folder's feature)"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..', '..'))
name = sys.argv[1] if len(sys.argv) > 1 else os.path.basename(HERE)
spec = open(os.path.join(ROOT, 'tests/features/web', name + '.feature'), encoding='utf-8').read().split('\n')
rows, tag = [], None
for l in spec:
    m = re.match(r'\s*@(CT\d+)\b', l)
    if m: tag = m.group(1); continue
    m = re.match(r'\s*(?:Scenario Outline|Scenario):\s*(.*)', l)
    if m and tag: rows.append((tag, m.group(1).strip())); tag = None
p = os.path.join(ROOT, '.claude/qa/web/features', name + '.cjs')
s = open(p, encoding='utf-8').read()
table = 'const TABLE = [\n' + '\n'.join("  { id: '%s', title: %s }," % (t, json.dumps(ti, ensure_ascii=False).replace("'", "\\'").replace('"', "'")) for t, ti in rows) + '\n];'
s = re.sub(r'const TABLE = \[\n.*?\n\];', lambda _: table, s, count=1, flags=re.S)
open(p, 'w', encoding='utf-8').write(s)
print(len(rows), 'rows')
