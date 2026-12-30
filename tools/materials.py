"""Materiales repetibles: normal (RG) + altura (B). Todo es ruido periódico; no hay fotos."""
import numpy as np, cv2, sys
out = sys.argv[1]; N = 1024; f = np.float32
ax = np.arange(N, dtype=f) / N; X, Y = np.meshgrid(ax, ax)
def vn(u, v, pu, pv, seed):
    g = np.random.default_rng(seed).random((pu, pv), dtype=f); iu, iv = np.floor(u).astype(int), np.floor(v).astype(int); a, b = (u - iu).astype(f), (v - iv).astype(f)
    a = a*a*a*(a*(a*6-15)+10); b = b*b*b*(b*(b*6-15)+10); I, J, K, L = iu % pu, (iu + 1) % pu, iv % pv, (iv + 1) % pv
    return (g[I, K]*(1-a) + g[J, K]*a)*(1-b) + (g[I, L]*(1-a) + g[J, L]*a)*b
def fbm(u, v, pu, pv, seed, o=6, g=.5):
    s = 0; a = 1; t = 0
    for i in range(o): k = 2**i; s = s + a * vn(u*pu*k, v*pv*k, pu*k, pv*k, seed + i); t += a; a *= g
    return s / t
def worley(u, v, p, seed):
    r = np.random.default_rng(seed); px, py = r.random((p, p)).astype(f), r.random((p, p)).astype(f); U, V = u*p, v*p; iu, iv = np.floor(U).astype(int), np.floor(V).astype(int)
    d1 = np.full(U.shape, 9, f); d2 = d1.copy()
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            I, J = iu + a, iv + b; d = np.hypot(I + px[I % p, J % p] - U, J + py[I % p, J % p] - V); d2 = np.where(d < d1, d1, np.minimum(d2, d)); d1 = np.minimum(d1, d)
    return d1, d2
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
def save(name, h, k):
    h = h - h.min(); h = h / h.max(); dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = 1 / np.sqrt(dx*dx + dy*dy + 1); im = np.stack([-dx*n*.5+.5, dy*n*.5+.5, h], -1)
    cv2.imwrite(f'{out}/{name}.webp', (np.clip(im, 0, 1)*255+.5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 88])
w1, w2 = fbm(X, Y, 4, 4, 1, 5) - .5, fbm(X, Y, 4, 4, 9, 5) - .5
# piedra caliza: grano, picaduras y grietas
u, v = X + w1*.12, Y + w2*.12
a1, a2 = worley(u, v, 5, 3); crack = 1 - ss(0, .045, a2 - a1); crack *= ss(.42, .62, fbm(X, Y, 5, 5, 40, 4))
p1, _ = worley(u, v, 38, 4); pits = (1 - ss(.10, .34, p1)) * ss(.45, .65, fbm(X, Y, 6, 6, 50, 4))
q1, _ = worley(u, v, 90, 6)
stone = fbm(X, Y, 5, 5, 20, 8, .55)*1.0 + fbm(X, Y, 40, 40, 60, 4, .6)*.22 - pits*.22 - crack*.30 - (1-ss(.1,.4,q1))*.05
save('stone', stone, 11)
# roca oscura: crestas y estratos
r = 0; a = 1
for i in range(7): k = 2**i; r = r + a*(1 - np.abs(vn((X+w1*.18)*3*k, (Y+w2*.18)*3*k, 3*k, 3*k, 70+i)*2-1))**2; a *= .52
b1, b2 = worley(X+w1*.2, Y+w2*.2, 7, 8)
rock = r*.62 + ss(0, .35, b2-b1)*.42 + fbm(X, Y, 48, 48, 90, 3)*.12
save('rock', rock, 13)
# madera: vetas a lo largo de Y, anillos deformados, nudos y grietas
wx = X + (fbm(X, Y, 3, 2, 100, 4) - .5)*.10
ring = np.zeros_like(X); knots = [(.23, .31, .035), (.71, .68, .045), (.48, .9, .028)]
bend = np.zeros_like(X)
for kx, ky, kr in knots:
    dx = (wx - kx + .5) % 1 - .5; dy = ((Y - ky + .5) % 1 - .5) * .42; d = np.hypot(dx, dy); bend += np.sign(dx) * np.exp(-(d/kr/1.6)**2) * kr * .9; ring += np.exp(-(d/kr)**2)*1.2
wx2 = wx + bend
grain = fbm(wx2, Y, 60, 3, 110, 4, .6); bands = .5 + .5*np.sin((wx2*18 + (fbm(X, Y, 6, 2, 120, 3) - .5)*5)*2*np.pi)
fine = fbm(wx2, Y, 170, 6, 130, 2)
cr = 1 - ss(0, .06, np.abs(fbm(wx2, Y, 26, 2, 140, 3) - .5)); cr *= ss(.55, .75, fbm(X, Y, 8, 3, 150, 3))
wood = grain*.55 + bands*.28 + fine*.28 - cr*.55 - ring*.25
save('wood', wood, 7)
# ruido de uso general: R fbm grueso, G fbm fino, B celdas
n = np.stack([ss(.2, .8, fbm(X, Y, 4, 4, 200, 7, .52)), ss(.25, .75, fbm(X, Y, 16, 16, 220, 5, .55)), np.clip(worley(X+w1*.05, Y+w2*.05, 16, 230)[0], 0, 1)], -1)
cv2.imwrite(f'{out}/noise.webp', cv2.resize((n*255).astype(np.uint8), (512, 512), interpolation=cv2.INTER_AREA)[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 95])
# nebulosa: dos velos de polvo en un sector de cielo (no se repite)
H, W = 768, 1536; x, y = np.meshgrid(np.linspace(0, 1, W, dtype=f), np.linspace(0, .5, H, dtype=f))
a = fbm(x, y, 4, 4, 300, 6) - .5; b = fbm(x + .3, y, 4, 4, 310, 6) - .5
c = fbm(x + a*.55, y + b*.55, 5, 5, 320, 8, .55); d = fbm(x + b*.8 + .2, y + a*.8, 7, 7, 340, 8, .58); e = fbm(x + a*.9 + .6, y - b*.7, 9, 9, 360, 8, .6)
band = np.exp(-((y*2 - .42 - (x - .5)*.35 + a*.5)/.42)**2)
dust = ss(.46, .74, e)*band
v1, v2 = ss(.42, .86, c)**1.6*(.25+band), ss(.46, .84, d)**1.8*(.2+band)
im = np.stack([v1, v2, dust], -1)
cv2.imwrite(f'{out}/nebula.webp', (np.clip(np.sqrt(np.clip(im, 0, 1)), 0, 1)*255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 86])
