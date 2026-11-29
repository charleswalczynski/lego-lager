"""Erzeugt variants.json aus Rebrickables part_relationships.csv(.gz)
(Download: rebrickable.com/downloads → part_relationships).
Nur M (andere Form) und A (Alternative) – Teile, die beim Sortieren als dasselbe Teil gelten.
Drucke (P), Muster (R), Paare (T) und Unterteile (B) bleiben bewusst getrennt.
Aufruf: python3 -I tools/build_variants.py part_relationships.csv.gz variants.json"""
import csv, gzip, json, sys, datetime
src, dst = sys.argv[1], sys.argv[2]
parent = {}
def find(x):
    parent.setdefault(x, x)
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
n = 0
op = gzip.open if src.endswith('.gz') else open
with op(src, 'rt', encoding='utf-8') as f:
    for row in csv.DictReader(f):
        if row['rel_type'] in ('M', 'A'):
            a, b = find(row['child_part_num'].strip()), find(row['parent_part_num'].strip())
            if a != b: parent[b] = a
            n += 1
groups = {}
for p in parent: groups.setdefault(find(p), []).append(p)
out = sorted(sorted(g) for g in groups.values() if len(g) > 1)
json.dump({'source': 'Rebrickable part_relationships (M, A)', 'built': datetime.date.today().isoformat(), 'pairs': n, 'groups': out}, open(dst, 'w'), separators=(',', ':'))
print(f'{n} Beziehungen, {len(out)} Gruppen')
