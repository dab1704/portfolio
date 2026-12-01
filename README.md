# Debangshu Banerjee · Portfolio

A 3D portfolio: a shaft lined with live screens, me on a lit stage, and project screens that fly out of the wall as you scroll. Everything is rendered live with three.js: no video files.

## Run it on your laptop

```bash
npm install
npm run dev
```

Open the link it prints (usually http://localhost:5173).

## Put it online for free (Vercel)

1. Create a new GitHub repo called `portfolio` and push this folder to it.
2. Go to vercel.com, sign in with GitHub, click **Add New → Project**, and pick the repo.
3. Vercel detects Vite automatically. Click **Deploy**.
4. You get a link like `portfolio-xyz.vercel.app`. Rename it under **Settings → Domains**.

Every `git push` redeploys the site automatically.

## What each file does

| File | What it does |
|---|---|
| `index.html` | All the text on the page: hero, 4 projects, about, contact. Edit words here. |
| `src/main.js` | The 3D engine: builds the room, stage, figure, light beam, and runs the camera script. |
| `src/textures.js` | Draws every screen image with code (Canvas 2D), including the 4 project screens. |
| `src/audio.js` | All sound, generated live with the Web Audio API. No audio files. |
| `src/style.css` | Layout, fonts, colours. |
| `src/figure.js` | Loads the 3D "me" and moves its 19 bones in code: walk, look up, reach, pull a screen out. |
| `public/me.json` | The 3D me: modelled and rigged in Blender (curly hair, navy shirt, jeans), Draco-compressed glTF. The .blend source is on the Desktop in `portfolio-figure`. |
| `public/draco/` | Decoder that unpacks the compressed model in the browser. |
| `public/oota.mp4` | 26-second loop of the real OotaPass demo, played on its screen. |
| `public/about.jpg` | The photo in the About section. |

## How it works

1. **One canvas behind, the story in front.** A fixed full-screen `<canvas>` sits behind normal HTML sections. Recruiters can still read and copy all the text.
2. **The room is built from code.** 720 screens are one `InstancedMesh`, so it costs one draw call. Each screen picks a tile from one big texture drawn at load time.
3. **The stage is procedural.** Circles are extruded with a 0.03 bevel. The flat face uses brushed metal (anisotropy); the edge is polished. Two materials per part.
4. **Lit like a photo studio.** A tiny scene with a softbox and two strip lights is baked into the environment (PMREM). Moving the mouse rotates that studio.
5. **The scroll directs the camera.** `SHOTS` in `main.js` is the camera script. Each section names a shot, the engine blends between them, and it eases toward the result every frame.
6. **One clock.** Everything reads the same `time`. In the project close-ups, time runs at 1/12 speed: real slow motion.
7. **Finish like film.** HDR → bloom (bright glints only) → ACES tone mapping → grain, vignette and slight colour fringing.
8. **Adaptive quality.** If the frame rate drops under 40 fps, resolution steps down, then bloom turns off.

## Interactions

- **Enter**: rings ignite, the light beam fires, and the screens switch on in a wave up the shaft. The click also turns on sound and phone tilt (browsers only allow these after a tap).
- **Blueprint (or press B)**: shows the wireframe with labelled callouts. It proves the site is geometry, not a video.

## Things to swap later

- `public/nabz.mp4` is a 21-second loop of the live Nabz demo, captured from nabz-egua.onrender.com.
- When the Code Red results are out, update the Laali card in `index.html` and `featureLaali`.
- Add a resume button in the contact section once you have a PDF.
