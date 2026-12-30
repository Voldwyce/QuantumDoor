"""Galaxia espiral vista de cara (disco) para la escena Galaxia.
RGB: emisión en espacio raíz (c = v*v*SCALE). El sombreador la inclina, le da grosor con varias capas y la hace girar.
Brazos en espiral logarítmica con filamentos (ruido en coordenadas de brazo), polvo que absorbe en el borde interior,
regiones HII rosas, cúmulos azules y cientos de miles de estrellas sueltas."""
import numpy as np, cv2, sys
N = int(sys.argv[2]) if len(sys.argv) > 2 else 2048
SS = N; rng = np.random.default_rng(5); f = np.float32
ax = (np.arange(SS, dtype=f) + .5) / SS * 2 - 1
X, Y = np.meshgrid(ax, ax); R = np.sqrt(X * X + Y * Y) + 1e-5; TH = np.arctan2(Y, X)

def lattice(p, per=None):
    return rng.random((p, p) if per is None else (p, per), dtype=np.float32)
def vnoise(u, v, pu, pv, seed):
    """ruido de valor suave, periódico en v (para el ángulo)"""
    g = np.random.default_rng(seed).random((pu, pv), dtype=np.float32)
    iu, iv = np.floor(u).astype(np.int32), np.floor(v).astype(np.int32); fu, fv = (u - iu).astype(f), (v - iv).astype(f)
    fu = fu * fu * (3 - 2 * fu); fv = fv * fv * (3 - 2 * fv)
    a = g[iu % pu, iv % pv]; b = g[(iu + 1) % pu, iv % pv]; c = g[iu % pu, (iv + 1) % pv]; d = g[(iu + 1) % pu, (iv + 1) % pv]
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv
def fbm(u, v, pv, seed, octs=6, gain=.55):
    s = np.zeros_like(u); a = .5; t = 0
    for o in range(octs):
        k = 2 ** o; s += a * vnoise(u * k + 31 * o, v * k, 257, pv * k, seed + o); t += a; a *= gain
    return s / t
def ss(a, b, x): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)

PITCH = 3.1
wob = fbm(X * 3 + 8, Y * 3 + 8, 257, 100, 4) - .5
wob2 = fbm(X * 9 + 20, Y * 9 + 20, 257, 140, 4) - .5
LR = np.log(R)
ph = TH + PITCH * LR + wob * 1.5 + wob2 * .45          # fase del brazo
ph1 = np.mod(ph, 2 * np.pi) / (2 * np.pi)
# filamentos: ruido muy estirado a lo largo del brazo
fil = fbm(LR * 9 + wob * 3, np.mod(ph * 0 + (TH + PITCH * LR) / (2 * np.pi), 1) * 24, 24, 200, 6, .6)
fil2 = fbm(LR * 26 + wob * 6, np.mod((TH + PITCH * LR) / (2 * np.pi), 1) * 22, 22, 300, 5, .62)
clump = fbm(X * 22 + 40, Y * 22 + 40, 257, 400, 6, .6)
def arm(offset, width, m=2):
    d = np.cos(m * ph + offset); return np.exp((d - 1) * width)
main = arm(0, 3.4) + .42 * arm(2.0, 5.) + .30 * arm(-1.9, 7.)
disk = np.exp(-R * 3.3); edge = ss(.985, .55, R)
arms = main * (0.35 + 1.5 * fil ** 1.8) * (.45 + 1.1 * clump ** 1.6)
old = np.exp(-R * 5.2)                                 # estrellas viejas, cálidas
bulge = np.exp(-(R / .055) ** 1.05) * 2.6 + np.exp(-(R / .16) ** 1.3) * .85
# polvo: carriles finos y oscuros en el borde interior del brazo, con plumas
dl = arm(.85, 9.) * (.25 + 1.5 * fil2 ** 1.6) + .45 * arm(-1.0, 12.) * fil2 + .35 * ss(.52, .8, fil2) * ss(.02, .2, R)
dust = np.clip(dl * ss(.035, .13, R) * ss(.98, .35, R) * 2.6, 0, 4)
warm = np.array([1.0, .74, .50], f); gold = np.array([1.0, .86, .70], f); blue = np.array([.40, .56, 1.0], f); vio = np.array([.72, .38, 1.0], f); mag = np.array([1., .25, .55], f)
t = ss(.05, .5, R)[..., None]; armc = vio * (1 - ss(.25, .75, R)[..., None]) + blue * ss(.25, .75, R)[..., None]
col = armc * (arms * np.exp(-R * 2.0) * edge * 1.25)[..., None]
col += (warm * (1 - t) + vio * t * .6) * (old * .62 * edge)[..., None]
col += gold * bulge[..., None]
ext = np.exp(-dust[..., None] * np.array([.75, 1.15, 1.5], f)); col *= ext
# regiones HII y cúmulos jóvenes sobre los brazos
P = (main * np.exp(-R * 1.5) * edge * clump ** 2); P[R < .12] = 0
def splat(n, prob, cols, smin, smax, bright, layer):
    p = prob.ravel().astype(np.float64); c = np.cumsum(p); c /= c[-1]
    idx = np.searchsorted(c, rng.random(n)); ys, xs = np.divmod(idx, SS)
    for y, x, k in zip(ys, xs, rng.random(n)):
        r = smin + (smax - smin) * k ** 3; q = int(r * 3) + 1
        y0, y1, x0, x1 = max(y - q, 0), min(y + q + 1, SS), max(x - q, 0), min(x + q + 1, SS)
        yy, xx = np.ogrid[y0 - y:y1 - y, x0 - x:x1 - x]; g = np.exp(-(yy * yy + xx * xx) / (2 * r * r)).astype(f)
        layer[y0:y1, x0:x1] += g[..., None] * cols * bright * (.4 + rng.random() * .9)
k = SS / 2048
splat(900, P ** 1.5, mag, 2.0 * k, 9 * k, .34, col); splat(1600, P ** 1.3, np.array([.55, .75, 1.], f), 1. * k, 5 * k, .42, col)
# polvo de estrellas: puntos de un píxel según el brillo del disco
lum = (arms * np.exp(-R * 1.9) * edge + old * .7 + .012 * edge) * np.exp(-dust * .8)
for n, b in ((650000, .055), (120000, .20), (9000, .9)):
    c = np.cumsum(lum.ravel().astype(np.float64)); c /= c[-1]; idx = np.searchsorted(c, rng.random(n)); tint = rng.random((n, 1)).astype(f)
    v = (np.array([1., .86, .74], f) * tint + np.array([.66, .78, 1.], f) * (1 - tint)) * (b * (.3 + rng.random((n, 1)).astype(f) ** 2 * 1.6))
    flat = col.reshape(-1, 3); np.add.at(flat, idx, v)
glow = cv2.GaussianBlur(col.astype(f), (0, 0), 10 * k); col = col * .9 + glow * .22
col *= ss(1., .8, R)[..., None]
np.save('/tmp/gal.npy', col.astype(f))
o = np.sqrt(np.clip(col / 2.5, 0, 1)); o = np.clip(o * 255 + rng.random(o.shape) - .5, 0, 255).astype(np.uint8)
cv2.imwrite(sys.argv[1], o[..., ::-1])
