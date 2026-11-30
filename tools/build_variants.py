"""Erzeugt variants.json aus Rebrickables part_relationships.csv(.gz)
(Download: rebrickable.com/downloads → part_relationships).
Nur M (andere Form) und A (Alternative) – Teile, die beim Sortieren als dasselbe Teil gelten.
Drucke (P), Muster (R), Paare (T) und Unterteile (B) bleiben bewusst getrennt.
Ausnahmen (sieht anders aus, obwohl Rebrickable es verknüpft): tools/not_same.txt
Aufruf: python3 -I tools/build_variants.py part_relationships.csv.gz variants.json"""
import csv, gzip, json, sys, datetime
src, dst = sys.argv[1], sys.argv[2]
parent = {}
def find(x):
    parent.setdefault(x, x)
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
import os
NOT_SAME = set()
for line in open(os.path.join(os.path.dirname(__file__), 'not_same.txt'), encoding='utf-8'):
    w = line.split('#')[0].split()
    if len(w) == 2: NOT_SAME.add(frozenset(w))
n = 0
op = gzip.open if src.endswith('.gz') else open
with op(src, 'rt', encoding='utf-8') as f:
    for row in csv.DictReader(f):
        if row['rel_type'] in ('M', 'A'):
            if frozenset((row['child_part_num'].strip(), row['parent_part_num'].strip())) in NOT_SAME: continue
            a, b = find(row['child_part_num'].strip()), find(row['parent_part_num'].strip())
            if a != b: parent[b] = a
            n += 1
groups = {}
for p in parent: groups.setdefault(find(p), []).append(p)
out = sorted(sorted(g) for g in groups.values() if len(g) > 1)
json.dump({'source': 'Rebrickable part_relationships (M, A)', 'built': datetime.date.today().isoformat(), 'pairs': n, 'groups': out}, open(dst, 'w'), separators=(',', ':'))
print(f'{n} Beziehungen, {len(out)} Gruppen')
