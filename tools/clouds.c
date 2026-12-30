/* Cumulus volumétricos para la escena Ruinas.
   Cada nube es un árbol de esferas (coliflor) volcado a una rejilla 3D y erosionado con ruido Perlin-Worley.
   La luz del sol y del cielo se precalcula por barrido en la rejilla y el rayo de cada píxel integra
   dispersión múltiple aproximada por octavas (Wrenninge 2013).
   Salida: RGBA 8 bits con color premultiplicado en espacio raíz (c = v*v*SCALE).
   gcc -O3 -march=native -ffast-math -fopenmp clouds.c -lm -o clouds && ./clouds out.rgba 3072 1024 */
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#define AZ0 -75.f
#define AZ1  75.f
#define EL0 -1.f
#define EL1  49.f
#define SCALE 2.0f
typedef struct { float x, y, z; } v3;
static inline float cl(float x, float a, float b){ return x < a ? a : x > b ? b : x; }
static inline float sst(float a, float b, float x){ x = cl((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
static unsigned rs = 1; static float rnd(void){ rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return (rs & 0xffffff) / 16777216.f; }

/* ruido 3D repetible: R = perlin-worley (formas), G = worley fino (borde) */
#define NN 128
static float *N1, *N2;
static unsigned h3(int x, int y, int z, int s){ unsigned h = x * 374761393u + y * 668265263u + z * 2147483647u + s * 1274126177u; h = (h ^ (h >> 13)) * 1274126177u; return h ^ (h >> 16); }
static float grad(int x, int y, int z, int p, int s, float fx, float fy, float fz){
  unsigned h = h3(((x % p) + p) % p, ((y % p) + p) % p, ((z % p) + p) % p, s);
  float a = (h & 1023) / 1023.f * 6.2831853f, u = ((h >> 10) & 1023) / 511.5f - 1, r = sqrtf(1 - u * u > 0 ? 1 - u * u : 0);
  return (cosf(a) * r * fx + sinf(a) * r * fy + u * fz); }
static float perlin(float x, float y, float z, int p, int s){
  int X = floorf(x), Y = floorf(y), Z = floorf(z); float f = x - X, g = y - Y, h = z - Z, r = 0;
  float u = f*f*f*(f*(f*6-15)+10), v = g*g*g*(g*(g*6-15)+10), w = h*h*h*(h*(h*6-15)+10);
  for (int i = 0; i < 8; i++){ int a = i & 1, b = (i >> 1) & 1, c = i >> 2;
    r += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * grad(X + a, Y + b, Z + c, p, s, f - a, g - b, h - c); }
  return r; }
static float worley(float x, float y, float z, int p, int s){
  int X = floorf(x), Y = floorf(y), Z = floorf(z); float m = 9;
  for (int c = -1; c < 2; c++) for (int b = -1; b < 2; b++) for (int a = -1; a < 2; a++){
    int i = X + a, j = Y + b, k = Z + c; unsigned h = h3(((i % p) + p) % p, ((j % p) + p) % p, ((k % p) + p) % p, s);
    float dx = i + (h & 1023) / 1023.f - x, dy = j + ((h >> 10) & 1023) / 1023.f - y, dz = k + ((h >> 20) & 1023) / 1023.f - z, d = dx*dx + dy*dy + dz*dz; if (d < m) m = d; }
  return 1 - sqrtf(m); }
static void mknoise(void){
  N1 = malloc(NN*NN*NN*4); N2 = malloc(NN*NN*NN*4);
  #pragma omp parallel for
  for (int z = 0; z < NN; z++) for (int y = 0; y < NN; y++) for (int x = 0; x < NN; x++){
    float u = (float)x / NN, v = (float)y / NN, w = (float)z / NN;
    float W = worley(u*4, v*4, w*4, 4, 1) * .55f + worley(u*8, v*8, w*8, 8, 2) * .28f + worley(u*16, v*16, w*16, 16, 3) * .17f;
    float P = perlin(u*4, v*4, w*4, 4, 5) * .6f + perlin(u*8, v*8, w*8, 8, 6) * .3f + perlin(u*16, v*16, w*16, 16, 7) * .15f;
    N1[(z*NN + y)*NN + x] = cl(W * .85f + P * .35f, 0, 1);
    N2[(z*NN + y)*NN + x] = cl(worley(u*8, v*8, w*8, 8, 11) * .5f + worley(u*16, v*16, w*16, 16, 12) * .3f + worley(u*32, v*32, w*32, 32, 13) * .2f, 0, 1); } }
static inline float tex(const float *t, float x, float y, float z){
  x = (x - floorf(x)) * NN; y = (y - floorf(y)) * NN; z = (z - floorf(z)) * NN;
  int X = (int)x & (NN-1), Y = (int)y & (NN-1), Z = (int)z & (NN-1), X1 = (X+1)&(NN-1), Y1 = (Y+1)&(NN-1), Z1 = (Z+1)&(NN-1);
  float f = x - (int)x, g = y - (int)y, h = z - (int)z;
  #define T(a,b,c) t[((c)*NN + (b))*NN + (a)]
  float a = T(X,Y,Z)*(1-f) + T(X1,Y,Z)*f, b = T(X,Y1,Z)*(1-f) + T(X1,Y1,Z)*f, c = T(X,Y,Z1)*(1-f) + T(X1,Y,Z1)*f, d = T(X,Y1,Z1)*(1-f) + T(X1,Y1,Z1)*f;
  return (a*(1-g) + b*g)*(1-h) + (c*(1-g) + d*g)*h; }

/* una nube: caja con rejilla propia */
typedef struct { v3 lo, hi; int nx, ny, nz; float c; float *d, *sun, *sky; float haze; } Cloud;
typedef struct { float x, y, z, r; } Sph;
static Sph S[60000]; static int ns;
static void grow(float x, float y, float z, float r, int lvl, float base){
  S[ns++] = (Sph){x, y, z, r}; if (!lvl || ns > 59000) return;
  int k = lvl == 2 ? 13 : 10;
  for (int i = 0; i < k; i++){ float a = rnd() * 6.2832f, u = rnd() * 1.35f - .35f; float q = sqrtf(1 - u*u > 0 ? 1 - u*u : 0), cr = r * (.3f + rnd() * .26f);
    float ny = y + u * r * .92f; if (ny - cr * .3f < base) ny = base + cr * .3f;
    grow(x + cosf(a) * q * r * .92f, ny, z + sinf(a) * q * r * .92f, cr, lvl - 1, base); } }
static Cloud mk(int seed, float az, float dist, float base, float width, float height, float cell, v3 sun){
  rs = seed * 7919 + 13; ns = 0; for (int i = 0; i < 20; i++) rnd();
  float cx = sinf(az * .0174533f) * dist, cz = cosf(az * .0174533f) * dist;
  int cols = 5 + (int)(width * 1.1f);
  for (int i = 0; i < cols; i++){ float t = cols > 1 ? (float)i / (cols - 1) * 2 - 1 : 0; t += (rnd() - .5f) * .25f;
    float prof = (1 - fabsf(t) * .72f) * (.30f + rnd() * .95f); float top = height * cl(prof, .16f, 1.0f);
    float lx = t * width * .5f, lz = (rnd() - .5f) * width * .35f; float y = 0, r = width * (.13f + rnd() * .06f);
    if (r > top * .7f) r = top * .7f;
    while (y < top){ float yy = y / (top + .01f); float rr = r * (1.05f - .42f * yy + .30f * yy * yy) * (.75f + rnd() * .5f);
      float X = cx + lx * cosf(az * .0174533f) + lz * sinf(az * .0174533f), Z = cz - lx * sinf(az * .0174533f) + lz * cosf(az * .0174533f);
      grow(X, base + y + rr * .45f, Z, rr, 2, base); y += rr * .95f; lx += (rnd() - .40f) * rr * .9f; lz += (rnd() - .5f) * rr * .5f; } }
  Cloud c; c.lo = (v3){1e9,1e9,1e9}; c.hi = (v3){-1e9,-1e9,-1e9};
  for (int i = 0; i < ns; i++){ Sph s = S[i]; c.lo.x = fminf(c.lo.x, s.x-s.r); c.hi.x = fmaxf(c.hi.x, s.x+s.r); c.hi.y = fmaxf(c.hi.y, s.y+s.r); c.lo.z = fminf(c.lo.z, s.z-s.r); c.hi.z = fmaxf(c.hi.z, s.z+s.r); }
  c.lo.y = base - .12f; float m = .15f; c.lo.x -= m; c.lo.z -= m; c.hi.x += m; c.hi.y += m; c.hi.z += m;
  c.c = cell; c.nx = (c.hi.x - c.lo.x) / cell + 2; c.ny = (c.hi.y - c.lo.y) / cell + 2; c.nz = (c.hi.z - c.lo.z) / cell + 2;
  size_t n = (size_t)c.nx * c.ny * c.nz; float *f = malloc(n * 4); for (size_t i = 0; i < n; i++) f[i] = -1;
  fprintf(stderr, "nube %d: %d esferas, %dx%dx%d\n", seed, ns, c.nx, c.ny, c.nz);
  #pragma omp parallel for schedule(dynamic,2)
  for (int k = 0; k < c.nz; k++){ float z = c.lo.z + k * cell;
    for (int i = 0; i < ns; i++){ Sph s = S[i]; float dz = z - s.z; float R = s.r * 1.25f; if (fabsf(dz) > R) continue;
      int y0 = cl((s.y - R - c.lo.y) / cell, 0, c.ny-1), y1 = cl((s.y + R - c.lo.y) / cell, 0, c.ny-1), x0 = cl((s.x - R - c.lo.x) / cell, 0, c.nx-1), x1 = cl((s.x + R - c.lo.x) / cell, 0, c.nx-1);
      for (int j = y0; j <= y1; j++){ float dy = c.lo.y + j * cell - s.y; float *row = f + ((size_t)k * c.ny + j) * c.nx;
        for (int x = x0; x <= x1; x++){ float dx = c.lo.x + x * cell - s.x; float v = (s.r - sqrtf(dx*dx + dy*dy + dz*dz)) ; if (v > row[x]) row[x] = v; } } } }
  /* distancia (km) -> densidad con erosión */
  c.d = f; float ns1 = .42f, ns2 = 1.5f;
  #pragma omp parallel for schedule(dynamic,2)
  for (int k = 0; k < c.nz; k++) for (int j = 0; j < c.ny; j++) for (int i = 0; i < c.nx; i++){
    size_t q = ((size_t)k * c.ny + j) * c.nx + i; float v = f[q]; if (v < -.25f){ f[q] = 0; continue; }
    float x = c.lo.x + i * cell, y = c.lo.y + j * cell, z = c.lo.z + k * cell;
    float a = tex(N1, x * ns1 + seed * .37f, y * ns1, z * ns1), b = tex(N2, x * ns2, y * ns2 + seed * .21f, z * ns2);
    float up = sst(base, base + height * .35f, y);
    v += (a - .52f) * .55f * (.5f + .5f * up) + (b - .45f) * .16f;
    float flat = sst(base - .02f, base + .10f + .10f * a, y);
    f[q] = sst(0.f, .085f, v) * flat; }
  c.sun = malloc(n * 4); c.sky = malloc(n * 4);
  /* luz: marcha corta y creciente hacia el sol / hacia arriba en cada celda */
  float sg = 26.f;
  #pragma omp parallel for schedule(dynamic,2)
  for (int k = 0; k < c.nz; k++) for (int j = 0; j < c.ny; j++) for (int i = 0; i < c.nx; i++){
    size_t q = ((size_t)k * c.ny + j) * c.nx + i;
    /* solo hace falta cerca de la nube */
    float t = 0, st = cell * 1.1f, tau = 0; float fx = i, fy = j, fz = k;
    for (int s = 0; s < 26; s++){ t += st; int X = fx + sun.x * t / cell + .5f, Y = fy + sun.y * t / cell + .5f, Z = fz + sun.z * t / cell + .5f;
      if (X < 0 || Y < 0 || Z < 0 || X >= c.nx || Y >= c.ny || Z >= c.nz) break; tau += c.d[((size_t)Z * c.ny + Y) * c.nx + X] * st; st *= 1.13f; }
    c.sun[q] = tau * sg;
    static const float D[5][3] = {{0,1,0},{.8f,.6f,0},{-.8f,.6f,0},{0,.6f,.8f},{0,.6f,-.8f}}; float sk = 0;
    for (int d = 0; d < 5; d++){ tau = 0; t = 0; st = cell * 2.f; for (int s = 0; s < 9; s++){ t += st; int X = fx + D[d][0] * t / cell + .5f, Y = fy + D[d][1] * t / cell + .5f, Z = fz + D[d][2] * t / cell + .5f;
      if (X < 0 || Y < 0 || Z < 0 || X >= c.nx || Y >= c.ny || Z >= c.nz) break; tau += c.d[((size_t)Z * c.ny + Y) * c.nx + X] * st; st *= 1.45f; } sk += expf(-tau * sg * .16f); }
    c.sky[q] = sk / 5; }
  c.haze = 1 - expf(-dist / 85.f);
  return c; }
static inline float tri(const Cloud *c, const float *a, float x, float y, float z){
  x = (x - c->lo.x) / c->c; y = (y - c->lo.y) / c->c; z = (z - c->lo.z) / c->c; int X = x, Y = y, Z = z;
  if (x < 0 || y < 0 || z < 0 || X >= c->nx - 1 || Y >= c->ny - 1 || Z >= c->nz - 1) return 0;
  float f = x - X, g = y - Y, h = z - Z; const float *p = a + ((size_t)Z * c->ny + Y) * c->nx + X; size_t sy = c->nx, sz = (size_t)c->nx * c->ny;
  float A = p[0]*(1-f)+p[1]*f, B = p[sy]*(1-f)+p[sy+1]*f, C = p[sz]*(1-f)+p[sz+1]*f, D = p[sz+sy]*(1-f)+p[sz+sy+1]*f;
  return (A*(1-g)+B*g)*(1-h) + (C*(1-g)+D*g)*h; }
static inline float hg(float c, float g){ float d = 1 + g*g - 2*g*c; return (1 - g*g) / (d * sqrtf(d)); }

int main(int ac, char **av){
  int W = atoi(av[2]), H = atoi(av[3]); mknoise();
  v3 sun = {-.74f, .50f, -.46f}; float l = sqrtf(sun.x*sun.x + sun.y*sun.y + sun.z*sun.z); sun.x /= l; sun.y /= l; sun.z /= l;
  Cloud C[16]; int n = 0; float q = ac > 4 ? atof(av[4]) : 1;
  /*        semilla  acimut dist base ancho alto celda */
  C[n++] = mk( 3,  26,  9.0f, 1.25f,  3.2f, 1.5f, .016f*q, sun);
  C[n++] = mk( 9, -27, 16.f, 1.2f,  9.5f, 7.6f, .034f*q, sun);
  C[n++] = mk(12,  19, 21.f, 1.2f, 10.5f, 5.6f, .040f*q, sun);
  C[n++] = mk(21,  -3, 27.f, 1.2f,  8.0f, 3.2f, .046f*q, sun);
  C[n++] = mk(33,  47, 19.f, 1.2f,  8.5f, 5.0f, .036f*q, sun);
  C[n++] = mk(41, -58, 20.f, 1.2f, 10.0f, 4.6f, .040f*q, sun);
  C[n++] = mk(55,   6, 40.f, 1.1f, 18.0f, 3.6f, .070f*q, sun);
  C[n++] = mk(61, -36, 42.f, 1.1f, 20.0f, 4.2f, .075f*q, sun);
  C[n++] = mk(67,  44, 42.f, 1.1f, 20.0f, 4.4f, .075f*q, sun);
  unsigned char *o = malloc((size_t)W * H * 4);
  const float SUN[3] = {3.7f, 3.36f, 2.86f}, SKY[3] = {.36f, .58f, 1.05f}, GRD[3] = {.30f, .40f, .56f}, HZ[3] = {.66f, .80f, .95f};
  #pragma omp parallel for schedule(dynamic,4)
  for (int py = 0; py < H; py++) for (int px = 0; px < W; px++){
    float az = (AZ0 + (AZ1 - AZ0) * (px + .5f) / W) * .0174533f, el = (EL1 - (EL1 - EL0) * (py + .5f) / H) * .0174533f;
    v3 d = {sinf(az) * cosf(el), sinf(el), cosf(az) * cosf(el)}; float T = 1, col[3] = {0, 0, 0};
    float mu = d.x*sun.x + d.y*sun.y + d.z*sun.z; unsigned h = h3(px, py, 7, 3); float jit = (h & 1023) / 1023.f;
    for (int ci = 0; ci < n && T > .004f; ci++){ Cloud *c = &C[ci]; float t0 = 0, t1 = 1e9;
      const float *dd = &d.x, *lo = &c->lo.x, *hi = &c->hi.x; for (int a = 0; a < 3; a++){ float i = 1 / (fabsf(dd[a]) < 1e-6f ? 1e-6f : dd[a]), A = lo[a] * i, B = hi[a] * i; if (A > B){ float s = A; A = B; B = s; } if (A > t0) t0 = A; if (B < t1) t1 = B; }
      if (t1 <= t0) continue; float st = c->c * .9f, sg = 26.f; float tl = 1, cc[3] = {0,0,0};
      for (float t = t0 + st * jit; t < t1 && T * tl > .004f; t += st){ float x = d.x*t, y = d.y*t, z = d.z*t; float den = tri(c, c->d, x, y, z);
        if (den <= .004f){ t += st * .6f; continue; }
        float e = tex(N2, x * 5.1f, y * 5.1f, z * 5.1f); den = cl((den - (1 - e) * .42f * (1 - den)) , 0, 1); if (den <= .002f) continue;
        float ts = tri(c, c->sun, x, y, z), sk = tri(c, c->sky, x, y, z), hy = cl((y - c->lo.y) / (c->hi.y - c->lo.y), 0, 1);
        float L = 0, a = 1, b = 1, g = 1; for (int oct = 0; oct < 4; oct++){ L += a * (.75f * hg(mu, .55f * g) + .25f * hg(mu, -.25f * g)) * expf(-ts * b); a *= .62f; b *= .30f; g *= .5f; }
        float powd = 1 - .55f * expf(-ts * 2.2f - den * 1.5f);
        float al = 1 - expf(-den * sg * st);
        for (int k = 0; k < 3; k++) cc[k] += tl * al * (SUN[k] * L * .42f * powd + SKY[k] * sk * (.50f + .26f * hy) + GRD[k] * (1 - hy) * .20f);
        tl *= 1 - al; }
      float A = 1 - tl, hz = 1 - (1 - c->haze) * (1 - .75f * expf(-fmaxf(el, 0) * 57.3f / 3.2f)); for (int k = 0; k < 3; k++) col[k] += T * (cc[k] * (1 - hz) + HZ[k] * A * hz); T *= tl; }
    /* cirros finos muy altos, estirados por el viento */
    { float s = 9.f / fmaxf(d.y, .06f), x = d.x * s, z = d.z * s; float w = tex(N1, x*.013f, .3f, z*.013f);
      float a = tex(N1, x * .035f + w*.35f, .1f, z * .010f + x*.02f) * .55f + tex(N1, x * .10f + w*.6f, .7f, z * .022f + x * .05f) * .3f + tex(N2, x*.25f + w, .2f, z*.05f) * .15f;
      float m = sst(.50f, .80f, a) * sst(.50f, .72f, w + .12f) * sst(.10f, .36f, d.y) * .5f; for (int k = 0; k < 3; k++) col[k] += T * m * (k == 2 ? 1.18f : k ? 1.14f : 1.12f); T *= 1 - m; }
    unsigned char *p = o + ((size_t)py * W + px) * 4; float dt = (((h >> 10) & 1023) / 1023.f - .5f);
    for (int k = 0; k < 3; k++) p[k] = cl(sqrtf(cl(col[k] / SCALE, 0, 1)) * 255 + .5f + dt * .8f, 0, 255); p[3] = cl((1 - T) * 255 + .5f, 0, 255); }
  FILE *f = fopen(av[1], "wb"); fwrite(o, 4, (size_t)W * H, f); fclose(f); return 0; }
