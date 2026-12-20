# Quantum Door

*Did I close the door?* Mark it when you leave, and check it from your phone when the doubt shows up halfway down the street.

**[Open the app](https://voldwyce.github.io/QuantumDoor/)**

<img src="./screenshot.png" width="900" alt="Quantum Door, Galaxia scene: the door open in a glowing pool under a spiral galaxy" />

## What it does

- Tap the door, the button or press Space to log that you closed or opened it.
- It tells you the state and how long ago it changed: *"Cerrada · hace 2 h 14 min, hoy 08:31"*.
- Keeps the last 30 changes in a history panel.
- Locks for 3 seconds after each change, so a pocket tap does not undo it.
- Installs to the home screen and works offline (manifest + service worker).
- Nothing leaves the device: state lives in `localStorage` and syncs between open tabs.

## Scenes

Three scenes you can switch from the header (the choice is remembered). Every one is built in code with three.js, with no models or image textures.

<img src="./docs/skins.png" width="900" alt="The three scenes, closed and open: Galaxia, Ruinas and Habitación" />

**Galaxia.** Glowing pools on terraces of dark rock under a huge spiral galaxy.
- The sky is one shader: a tilted spiral with warped arms, dust lanes and a slow spin, plus nebula veils, twinkling stars and four-point flares.
- The terrain is a terraced heightfield. The water reflects in real time, and its edge glows wherever it meets the rock, read from a height map of the terrain.
- Ripples run out from the base of the door, and a stronger wave goes out each time you toggle it.
- Through the open door there is another space, rendered from the viewer's own angle so it has real depth, with sparks drifting out of it.

**Ruinas.** A summer afternoon in shallow water between mossy stone ruins.
- The cumulus clouds are drawn in two-tone anime shading, and the mountains fade into the haze.
- The walls are stacked from instanced blocks that crumble towards the top. Sixteen thousand grass blades move in the wind.
- The door's peeling green paint is generated on a canvas. Its broken window already shows another sky.
- Opening it reveals a dusk with the Milky Way and a calm sea. Its pink light lands on the water and tints the whole scene towards evening.

**Habitación.** An interior door in a plaster wall, with the light in the room behind it.
- When the door opens, a warm spotlight casts its shadow across the floor and dust drifts in the beam.

All three share the same state logic, the damped spring that swings the door, and a post-processing stack (bloom, film grain, vignette and a touch of chromatic aberration). On phones the camera reframes so the door sits above the text.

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
| `main.js` | State, history, scene switching and the door spring |
| `scenes/` | `galaxia.js`, `ruinas.js`, `habitacion.js` and the shared `lib.js` (water, door, sparks, post-processing) |
| `style.css` | Typography, layout and the cooldown bar |
| `sw.js`, `manifest.webmanifest` | Offline cache and install as an app |
