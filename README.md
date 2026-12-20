# Quantum Door

*Did I close the door?* Mark it when you leave, and check it from your phone when the doubt shows up halfway down the street.

**[Open the app](https://voldwyce.github.io/QuantumDoor/)**

<img src="./screenshot.png" width="900" alt="Quantum Door: the door open, warm light from the room behind it spilling onto the floor" />

## What it does

- Tap the door, the button or press Space to log that you closed or opened it.
- It tells you the state and how long ago it changed: *"Cerrada · hace 2 h 14 min, hoy 08:31"*.
- Keeps the last 30 changes in a history panel.
- Locks for 3 seconds after each change, so a pocket tap does not undo it.
- Installs to the home screen and works offline (manifest + service worker).
- Nothing leaves the device: state lives in `localStorage` and syncs between open tabs.

## The scene

The door is rendered in real time with three.js, no models or image textures. Everything is built in code:

- A plaster wall extruded around the doorway, with normal and roughness maps generated from canvas noise.
- A painted panel door with mouldings, brass lever handles, roses and hinges, opening inward on a damped spring that settles with a small bounce when it shuts.
- The light lives in the room behind the door. When it opens, a warm spotlight casts the door's shadow onto the floor, dust drifts in the beam and a thin line leaks under the door when it is closed.
- AgX tone mapping, image-based lighting from a room environment, soft shadow maps, light bloom, film grain and vignette.
- The camera shifts its view offset so the door sits beside the text on desktop and above it on phones, with slight pointer parallax.

The interface around it is typographic: Instrument Serif for the state, JetBrains Mono for the details.

## Run it locally

```bash
git clone https://github.com/Voldwyce/QuantumDoor.git
cd QuantumDoor
python -m http.server 8000   # then open http://localhost:8000
```

No build step: three.js loads from a CDN through an import map.

| File | What it does |
|---|---|
| `index.html` | Layout, history panel, import map |
| `main.js` | State and history, scene, materials, lighting and post-processing |
| `style.css` | Typography, layout and the cooldown bar |
| `sw.js`, `manifest.webmanifest` | Offline cache and install as an app |
