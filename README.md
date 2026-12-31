# Quantum Door

*Did I close the door?* Mark it when you leave, and check it from your phone when the doubt shows up halfway down the street.

**[Open the app](https://voldwyce.github.io/QuantumDoor/)**

<img src="./docs/galaxia.webp" width="960" alt="The door opens in the middle of a glowing pool under a spiral galaxy; behind it there is a summer afternoon" />

Until you look, the door is open and closed at the same time. So when you come in it hesitates for a moment, and then settles on whatever you last wrote down.

## What it does

- Tap the door, the button or press Space to log that you closed or opened it.
- It tells you the state and how long ago it changed: *"Cerrada, hace 2 h 14 min, hoy 08:31"*.
- Keeps the last 30 changes in a history panel.
- Locks for 3 seconds after each change, so a pocket tap does not undo it.
- Installs to the home screen and works offline.
- Nothing leaves the device: state lives in `localStorage` and syncs between open tabs.

## The scenes

The door never opens onto what is behind it. They come in pairs: Galaxia and Ruinas **open onto each other**, and so do Dunas and Mar. Even closed, you can see the other side through its little window. Habitación is the quiet one, on its own.

Pick one in the gallery (the button at the top, or press G): five doors side by side, and the one you point at opens.

<img src="./docs/gallery.webp" width="960" alt="The gallery: five doors in a row, the one under the pointer wider and open" />

<img src="./docs/skins.webp" width="960" alt="Galaxia, Ruinas, Dunas, Mar and Habitación, each with the door closed and open" />

Everything runs in real time on three.js and WebGL 2. There are no downloaded models or photos: geometry is built in code, and the few textures are rendered by the programs in [`tools/`](./tools).

**Galaxia.** An amphitheatre of bioluminescent pools under a spiral galaxy.
- The pools are warped Voronoi cells, each with its own water level, rim and depth. The function is baked to a texture on the GPU, and the terrain mesh, the water and the plants all read from it.
- The galaxy disc is tilted, given thickness with stacked layers and spun slowly.
- When the door opens, sunlight from the other side comes through. Each pixel of rock and water traces back to the doorway, so the light patch follows the door as it swings, with a soft edge that widens with distance.

<img src="./docs/ruinas.webp" width="960" alt="The same door in a flooded cloister, in daylight; it opens onto the galaxy" />

**Ruinas.** A sunken cloister on a summer afternoon.
- The clouds are volumetric. `tools/clouds.c` grows each one as a tree of spheres, erodes it with Perlin-Worley noise and lights it with multiple scattering.
- The arches are built voussoir by voussoir and the columns drum by drum. A shader chips the edges, stains the stone and grows moss where it would hold water.
- 46,000 blades of grass, ivy and two trees share one wind field. Opening the door sends a gust through all of it.
- The water is clear: flagstones and caustics below, a planar reflection above, blended by viewing angle.

<img src="./docs/dunas.webp" width="960" alt="A door in the desert at dusk opens onto the bottom of the sea; bubbles and fish drift out of it" />

**Dunas.** The last light in the desert, a huge moon, and your own footprints leading to the door. Behind it is the bottom of the sea.
- Dune-on-dune shadows are marched once over the baked height field, because the sun does not move.
- Wind ripples, footprints and the glint of single grains are computed per pixel, so they stay sharp up close.
- The water stays in, but its light does not: moving caustics fall on the sand through the doorway.
- Bubbles drift out. If you leave the door open, the fish follow, and they hurry back when you close it.

<img src="./docs/mar.webp" width="960" alt="A door on a reef at the bottom of the sea opens onto the desert at dusk, while a whale passes behind" />

**Mar.** The other side of that desert door: a reef, a kelp forest, jellyfish, and a humpback whale passing in the distance.
- Water absorbs red first, so colour fades with distance the way it does on a real dive. The door's light brings it back.
- Sun shafts are marched through the water in the post pass, and caustics are added to the sunlight of every material.
- Corals grow from a branching rule. The reef has started to take over the door frame.
- Opening the door lets in dusk light and desert sand, and pushes the kelp and seagrass aside.

**Habitación.** A dark hallway with an oxblood door. Sun comes in through the windows of the room behind, crosses the doorway and falls on the herringbone floor.

### The renderer

`scenes/engine.js` is a small HDR pipeline written for this project: 4x MSAA, ambient occlusion from depth, height fog, mip-chain bloom, light shafts from the doorway, ACES tone mapping and film grain. If the frame rate drops, it lowers the resolution first and then rebuilds the scene with less geometry.

The portals are not videos or cameras. Each pixel of the doorway casts a ray into the other world's sky, water and grass, so the view shifts as you move.

## Run it locally

```bash
git clone https://github.com/Voldwyce/QuantumDoor.git
cd QuantumDoor
python -m http.server 8000   # then open http://localhost:8000
```

There is no build step. Three.js loads from a CDN through an import map.

| Path | What it does |
|---|---|
| `main.js` | State, history, scene gallery and the door's spring |
| `scenes/engine.js` | Render pipeline, GPU-baked terrain, adaptive quality |
| `scenes/worlds.js` | The skies, the sea and the desert, shared by the scenes and the portals |
| `scenes/door.js` | The door, its peeling paint, the portals and the light through them |
| `scenes/water.js` | Reflective water with ripples |
| `scenes/galaxia.js`, `ruinas.js`, `dunas.js`, `mar.js`, `habitacion.js` | The scenes |
| `scenes/fish.js` | The fish, shared by Dunas and Mar |
| `tools/` | Offline renderers for the clouds, the galaxy and the tileable materials |

To rebuild the textures:

```bash
gcc -O3 -march=native -ffast-math -fopenmp tools/clouds.c -lm -o clouds
./clouds clouds.rgba 3072 1024 && python tools/pack_clouds.py clouds.rgba assets/clouds.webp
python tools/galaxy.py galaxy.png 2048      # then convert to assets/galaxy.webp
python tools/materials.py assets
```
