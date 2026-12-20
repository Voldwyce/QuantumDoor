<div align="center">

# 🚪 Quantum Door

**"Did I close the door?"** Mark it the moment you leave, and check it from your phone when the doubt hits you on the bus.

**[▶ Open the app](https://voldwyce.github.io/QuantumDoor/)**

![three.js](https://img.shields.io/badge/three.js-0d1117?style=flat-square&logo=threedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-0d1117?style=flat-square&logo=javascript&logoColor=f7df1e)
![PWA](https://img.shields.io/badge/PWA-installable_·_offline-0d1117?style=flat-square&logo=pwa&logoColor=5a0fc8)
![GLSL](https://img.shields.io/badge/GLSL-shaders-0d1117?style=flat-square&logo=opengl&logoColor=5586a4)

<img src="./screenshot.png" width="900" alt="Quantum Door closed (blue), open with a swirling portal (green), and the mobile view" />

</div>

## What it does

- **One tap to log it:** tap the door (or the button) when you close or open it.
- **Answers the doubt:** shows whether it's closed and for how long, e.g. *"Closed 2 h 14 min ago · today, 08:31"*.
- **History:** the last 30 changes, with day and time.
- **Safe against accidental taps:** after each change it locks for 3 seconds, with a countdown ring.
- **Works like an app:** add it to your home screen; it opens instantly and works offline (PWA + service worker).
- **Private by design:** nothing leaves your device; the state lives in your browser's `localStorage`.

## The scene

A real-time **three.js** scene with post-processing bloom:

- A metal door frame with neon edges and a circuit-engraved panel (procedural canvas texture) on a hinge.
- When it opens, a **GLSL vortex** portal swirls behind it and particles stream out of it.
- Twinkling starfield, holographic rings and a grid floor with pulsing waves, all shifting from **blue (closed)** to **green (open)**.
- Gentle parallax with the pointer, a responsive camera for phones, and `prefers-reduced-motion` support.

## Run it locally

```bash
git clone https://github.com/Voldwyce/QuantumDoor.git
cd QuantumDoor
python -m http.server 8000   # then open http://localhost:8000
```

No build step: three.js loads from a CDN through an import map.

| File | What it does |
|---|---|
| `index.html` | Layout, status card, history drawer, import map |
| `main.js` | Door state and history, three.js scene, shaders, animation loop |
| `style.css` | Glass UI, neon theme, countdown ring |
| `sw.js` · `manifest.webmanifest` | Offline cache and install as an app |
