"""Stapelbare Sichtkästen (Gridfinity-kompatibel) + flach druckbare Nummern-Etiketten.
Kasten: Füße je Rasterfeld, Stapelrand oben, Öffnung vorne, Mulde, Lichtschlitze, Etikettenrahmen vorne."""
import sys, numpy as np
sys.path.insert(0, '/home/claude/grid')
import gen
from gen import G, CLR, slab, frustum, foot, text_cs, rrect, save
from manifold3d import Manifold

LIP = 4.4

def stack_bin(nx=2, ny=3, u=8, wall=1.6):
    H = 7 * u
    W, D = G * nx - 2 * CLR, G * ny - 2 * CLR
    m = Manifold()
    for i in range(nx):
        for j in range(ny):
            m += foot().translate([(i - (nx - 1) / 2) * G, (j - (ny - 1) / 2) * G, 0])
    floor = 4.75 + 1.4
    m += slab(W, D, 3.75, 4.75, H + LIP)
    iw, idp = W - 2 * wall, D - 2 * wall
    m -= slab(iw, idp, 3.75 - wall, floor, H + 0.01)
    # Stapelrand (Profil wie Grundplatte): oben fast bündig, innen 45° / senkrecht / 45°
    t, td = W - 0.8, D - 0.8
    cut = (frustum(t - 1.4, td - 1.4, 2.9, H + 3.7, t, td, 3.35, H + LIP + 0.01)
           + slab(t - 1.4, td - 1.4, 2.9, H + 1.9, H + 3.71)
           + frustum(W - 5.2, D - 5.2, 1.0, H - 0.01, t - 1.4, td - 1.4, 2.9, H + 1.91))
    m -= cut
    # 45°-Stütze unter dem Stapelrand innen (druckbar ohne Stützen)
    ring = frustum(iw, idp, 3.75 - wall, H - 1.6, iw, idp, 3.75 - wall, H) - frustum(iw - 0.02, idp - 0.02, 3.0, H - 1.6, W - 5.2, D - 5.2, 1.0, H)
    m += ring
    # Mulde vorne (y = -)
    R = 14.0
    blk = Manifold.cube([iw, R, R]).translate([-iw / 2, -idp / 2, floor])
    cyl = Manifold.cylinder(iw + 2, R, R, 96).rotate([0, 90, 0]).translate([-iw / 2 - 1, -idp / 2 + R, floor + R])
    m += blk - cyl
    # Öffnung vorne: ab z0 bis oben, seitlich 9 mm Pfosten, unten abgerundet
    z0 = 30.0
    ow = W - 2 * 9
    opening = (Manifold.cube([ow, 12, H + LIP - z0 + 2]).translate([-ow / 2, -D / 2 - 6, z0 + 6])
               + Manifold.cylinder(12, 6, 6, 48).rotate([-90, 0, 0]).translate([-ow / 2 + 6, -D / 2 - 6, z0 + 6])
               + Manifold.cylinder(12, 6, 6, 48).rotate([-90, 0, 0]).translate([ow / 2 - 6, -D / 2 - 6, z0 + 6])
               + Manifold.cube([ow - 12, 12, 7]).translate([-ow / 2 + 6, -D / 2 - 6, z0]))
    m -= opening
    # Lichtschlitze in beiden Seitenwänden, oben
    for sx in (-1, 1):
        for zc in (H - 9,):
            sl = Manifold.cube([6, D - 44, 4]).translate([sx * W / 2 - 3, -D / 2 + 28, zc])
            m -= sl
    # Etikettenrahmen vorne (Etikett 50 x 18 mm), erhaben 1,2 mm
    lw, lh, fz = 52.0, 20.0, 4.75 + (z0 - 4.75) / 2
    frame = (Manifold.cube([lw + 2.4, 1.2, lh + 2.4]) - Manifold.cube([lw, 1.3, lh]).translate([1.2, -0.05, 1.2]))
    m += frame.translate([-(lw + 2.4) / 2, -D / 2 - 1.2, fz - (lh + 2.4) / 2])
    return m, dict(H=H + LIP, W=W, D=D, vol=round(iw * idp * (H - floor) * 0.85 / 1000))

def label(n, w=50.0, h=18.0, base=1.2, rise=0.6):
    m = slab(w, h, 1.5, 0, base)
    tcs, tw = text_cs(str(n), min(12.0, h * 0.7))
    if tw > w - 6: tcs = tcs.scale([(w - 6) / tw, (w - 6) / tw])
    return m + tcs.extrude(rise).translate([0, 0, base])

def label_sheet(nums, cols=4, w=50.0, h=18.0, gap=3.0):
    m = Manifold()
    rows = (len(nums) + cols - 1) // cols
    for k, n in enumerate(nums):
        c, r = k % cols, k // cols
        m += label(n, w, h).translate([(c - (cols - 1) / 2) * (w + gap), ((rows - 1) / 2 - r) * (h + gap), 0])
    return m

if __name__ == '__main__':
    out = sys.argv[1]
    m, info = stack_bin()
    t = save(m, f'{out}/Sichtkasten_2x3.stl'); print('Kasten', np.round(t.extents, 1), info)
    a, b = int(sys.argv[2]), int(sys.argv[3])
    t = save(label_sheet(list(range(a, b + 1))), f'{out}/Etiketten_{a}-{b}.stl'); print('Etiketten', np.round(t.extents, 1))
