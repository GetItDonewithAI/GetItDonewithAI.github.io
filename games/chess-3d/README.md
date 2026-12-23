# Chess 3D

A 3D version of the arcade chess game, built with Three.js. It has the same rules,
computer levels and themes (Classic and Lake Day) as the 2D game in `../chess/`.

## Needs a web server

This game uses JavaScript modules (`<script type="module">` and an import map), and
browsers block modules on pages opened straight from a folder (`file://`). It works on:

- **Synology Web Station**: copy the whole `games` folder over, keeping `chess/` and
  `chess-3d/` side by side, because the 3D game loads the shared rules from `../chess/engine.js`.
- **GitHub Pages**: push as usual.

To test on your own computer, start a web server in the `games` folder (the folder that
holds both `chess` and `chess-3d`), then open http://localhost:8000/chess-3d/.
Use either one-line command, depending on what's installed:

```
python -m http.server 8000
```

```
npx http-server -p 8000
```

The 2D game in `../chess/` still works when opened straight from the folder.

## What's in the folder

| File | What it does |
| --- | --- |
| `index.html` | Page, CSS, on-screen buttons and dialogs, import map |
| `main.js` | Game flow, touch and keyboard input, computer player, saving |
| `scene3d.js` | Renderer, both theme scenes, animations, camera views, tap picking |
| `pieces3d.js` | Every piece, built from Three.js geometry in code, plus loading the Lake Day queen model (falls back to the built-in speedboat if a file fails to load) |
| `Models/` | Lake Day queen models: `speedboat-white.glb` and `speedboat-navy.glb`. The folder name has a capital M, and GitHub Pages and Synology are case-sensitive |
| `textures.js` | Wood, water, sand, sky and label textures, painted on canvases in code |
| `sound.js` | Web Audio sounds, the same as the 2D game |
| `lib/` | Three.js r188 (module build), OrbitControls, GLTFLoader, BufferGeometryUtils and SkeletonUtils (GLTFLoader needs it). Stored locally, no CDN |

The chess rules and the computer player live in `../chess/engine.js`, which the 2D game
uses too. The computer thinks in a Web Worker, created from that file's own source code
through a Blob, so it needs no extra file paths and runs the same on Synology and GitHub
Pages. Run the rules tests with `node ../chess/engine.test.js`.

## Controls

- **Tap** a piece, then tap a square. Glowing dots show moves and rings show captures.
- **One-finger drag** orbits the camera. **Pinch** zooms.
- **Camera** button (or **C**): Player view, Top-down, Side view.
- Keyboard: arrows move the highlighted square, **Enter** selects or moves, **U** undo,
  **N** new game, **C** camera, **T** theme, **M** mute, **H** hint, **Esc** deselect.
- **?** key or a **three-finger tap** shows the frames-per-second counter.
- **Reduce effects** (on the New game screen) turns off shadows, water motion and bobbing.
