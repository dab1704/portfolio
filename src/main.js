// ============================================================
//  Debangshu Banerjee · portfolio engine
//  One fixed three.js canvas behind normal HTML sections.
//  The scroll position picks a "shot" from a camera script,
//  and the engine eases toward it every frame.
// ============================================================
import './style.css';
import '@fontsource/unbounded/latin-500.css';
import '@fontsource/unbounded/latin-800.css';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { setRewiredPhoto, makeAtlas, makeFeature, makeCircularBrush, makeDot, ATLAS_COLS, ATLAS_ROWS } from './textures.js';
import { Sound } from './audio.js';
import { createFigure } from './figure.js';

const $ = (s) => document.querySelector(s);
const isMobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = new Sound();
const V = (a) => new THREE.Vector3(...a);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

boot();

async function boot() {
  // ---------- renderer (or a graceful fallback) ----------
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: false, powerPreference: 'high-performance' });
  } catch (e) {
    document.body.classList.add('no-webgl');
    setupPageOnly();
    return;
  }
  let pixelRatio = Math.min(window.devicePixelRatio, isMobile ? 1.75 : 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#02030a');
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 400);

  setProgress(10);
  await Promise.all([
    document.fonts.load('800 40px Unbounded'), document.fonts.load('500 40px Unbounded'),
    document.fonts.load('italic 40px "Instrument Serif"'), document.fonts.load('600 20px Inter'),
    document.fonts.load('500 20px "JetBrains Mono"'),
  ]).catch(() => {});
  setProgress(30);

  // ---------- the light studio (baked into the environment) ----------
  // A tiny dark room with one off-axis softbox and two strip lights.
  // Metal only looks good because of what it reflects.
  {
    const studio = new THREE.Scene();
    const panel = (w, h, power, pos, color = 0xffffff) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(...pos); m.lookAt(0, 0, 0); studio.add(m);
    };
    panel(22, 14, 3.2, [-22, 20, 20]);               // key softbox
    panel(2.4, 34, 7, [30, 4, 12]);                  // strip light (edge line)
    panel(2.4, 34, 5, [-26, 4, -18], 0x8fb0ff);      // second strip, cool
    panel(40, 6, 1.4, [0, -16, 0], 0x2f6bff);        // blue bounce from the floor
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio, 0.02).texture;
    scene.environmentIntensity = 0.9;
    pmrem.dispose();
  }

  // ---------- shared clock ----------
  const U = {
    uTime: { value: 0 }, uSpin: { value: 0 }, uPower: { value: 0 }, uBlueprint: { value: 0 },
    uMouse: { value: new THREE.Vector2(9, 9) }, uDim: { value: 0 }, uAspect: { value: 1 },
  };

  // ---------- the shaft of screens (one InstancedMesh = one draw call) ----------
  const R = 7.2;
  const ROWS = isMobile ? 22 : 30;
  const PER = 24;
  const ROW_H = 1.2, GAP = 0.13;
  const PANEL_W = (Math.PI * 2 * R) / PER - 0.16;

  function bentPlane(w, h, radius, segs = 12) {
    const g = new THREE.PlaneGeometry(w, h, segs, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), a = x / radius;
      p.setXYZ(i, radius * Math.sin(a), p.getY(i), radius - radius * Math.cos(a));
    }
    g.computeVertexNormals();
    return g;
  }

  const atlas = makeAtlas();
  atlas.anisotropy = renderer.capabilities.getMaxAnisotropy();
  setProgress(50);

  const panelGeo = bentPlane(PANEL_W, ROW_H, R);
  const count = ROWS * PER;
  const aTile = new Float32Array(count), aSeed = new Float32Array(count);
  const panelMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uMouse: U.uMouse, uDim: U.uDim, uAspect: U.uAspect, uAtlas: { value: atlas }, uGrid: { value: new THREE.Vector2(ATLAS_COLS, ATLAS_ROWS) } },
    vertexShader: /* glsl */`
      attribute float aTile; attribute float aSeed; attribute float aRow;
      uniform float uSpin;
      varying vec2 vUv; varying float vSeed; varying float vTile; varying vec3 vWorld; varying float vRow; varying vec2 vNdc;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        // each row turns as one rigid ring (no shearing): higher rows turn faster = vortex
        float ang = uSpin * (0.15 + aRow * 1.3);
        float c = cos(ang), s = sin(ang);
        wp.xz = vec2(c * wp.x + s * wp.z, -s * wp.x + c * wp.z);
        vUv = uv; vSeed = aSeed; vTile = aTile; vWorld = wp.xyz; vRow = aRow;
        gl_Position = projectionMatrix * viewMatrix * wp;
        vNdc = gl_Position.xy / gl_Position.w;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uAtlas; uniform vec2 uGrid; uniform vec2 uMouse; uniform float uDim, uAspect; varying vec2 vNdc;
      uniform float uTime, uPower, uBlueprint;
      varying vec2 vUv; varying float vSeed; varying float vTile; varying vec3 vWorld; varying float vRow;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec2 cell = vec2(mod(vTile, uGrid.x), floor(vTile / uGrid.x));
        vec2 q = clamp(vUv, 0.004, 0.996);
        vec2 uv = vec2((cell.x + q.x) / uGrid.x, 1.0 - (cell.y + 1.0 - q.y) / uGrid.y);
        vec3 col = texture2D(uAtlas, uv).rgb;

        // power-on: a wave that climbs the shaft, row by row
        float start = vRow * 0.72 + vSeed * 0.06;
        float on = smoothstep(start, start + 0.1, uPower);
        // screens stutter only while they switch on, then hold steady
        float switching = on * (1.0 - on) * 4.0;
        on *= 1.0 - switching * step(0.45, hash(floor(uTime * 22.0) + vSeed * 91.0));
        float flash = switching * 0.9;
        float gain = 0.42 + 0.5 * hash(vSeed * 17.0);
        if (vSeed > 0.94) gain = 1.9; // a few hot screens catch the bloom
        col *= gain * on;
        col *= 0.9 + 0.1 * sin(vUv.y * 420.0); // scanlines

        // thin lit bezel
        float d = min(min(vUv.x, 1.0 - vUv.x) * 1.5, min(vUv.y, 1.0 - vUv.y));
        float rim = 1.0 - smoothstep(0.0, 0.012, d);
        col = mix(col, vec3(0.5, 0.65, 1.0) * 0.8 * on, rim * 0.6);
        col += vec3(0.35, 0.55, 1.3) * flash;

        // fade with distance so the room has depth
        float dist = distance(cameraPosition, vWorld);
        col *= exp(-dist * 0.028);
        // screens near the cursor wake up; the whole wall dims while a project is out
        float near = 1.0 - smoothstep(0.0, 0.45, length((vNdc - uMouse) * vec2(uAspect, 1.0)));
        col *= (1.0 + near * 1.1 * on) * (1.0 - uDim * 0.65);

        // blueprint: just the edges and a grid
        vec2 g = abs(fract(vUv * vec2(8.0, 5.0)) - 0.5);
        float grid = step(0.47, max(g.x, g.y));
        vec3 bp = vec3(0.35, 0.62, 1.0) * (rim * 1.4 + grid * 0.18);
        col = mix(col, bp, uBlueprint);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const shaft = new THREE.InstancedMesh(panelGeo, panelMat, count);
  {
    const dummy = new THREE.Object3D();
    let n = 0, s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const aRow = new Float32Array(count);
    for (let r = 0; r < ROWS; r++) {
      const y = 0.95 + r * (ROW_H + GAP);
      for (let j = 0; j < PER; j++) {
        const phi = (j / PER) * Math.PI * 2 + (r % 2) * (Math.PI / PER);
        dummy.position.set(Math.sin(phi) * R, y, Math.cos(phi) * R);
        dummy.rotation.set(0, phi + Math.PI, 0);
        dummy.updateMatrix();
        shaft.setMatrixAt(n, dummy.matrix);
        aTile[n] = Math.floor(rnd() * ATLAS_COLS * ATLAS_ROWS);
        aSeed[n] = rnd();
        aRow[n] = r / (ROWS - 1);
        n++;
      }
    }
    panelGeo.setAttribute('aTile', new THREE.InstancedBufferAttribute(aTile, 1));
    panelGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
    panelGeo.setAttribute('aRow', new THREE.InstancedBufferAttribute(aRow, 1));
    shaft.frustumCulled = false;
  }
  scene.add(shaft);
  $('#count').textContent = count.toLocaleString('en-IN');

  // dark wall behind the screens
  const SHAFT_TOP = 0.95 + ROWS * (ROW_H + GAP);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.2, R + 0.2, SHAFT_TOP + 1, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: '#030510', side: THREE.BackSide }));
  wall.position.y = (SHAFT_TOP + 1) / 2;
  scene.add(wall);

  // ---------- the stage (procedural, extruded, brushed metal) ----------
  const brush = makeCircularBrush();
  const satin = new THREE.MeshPhysicalMaterial({ color: '#8d9099', metalness: 1, roughness: 0.3, anisotropy: 0.8, anisotropyMap: brush });
  const polished = new THREE.MeshPhysicalMaterial({ color: '#dde0e8', metalness: 1, roughness: 0.07 });
  const darkSatin = new THREE.MeshPhysicalMaterial({ color: '#2b2f3a', metalness: 1, roughness: 0.38, anisotropy: 0.6, anisotropyMap: brush });
  const stage = new THREE.Group();
  const UV_R = 3.4;
  function disc(radius, depth, y, faceMat, hole = 0) {
    const shape = new THREE.Shape(); shape.absarc(0, 0, radius, 0, Math.PI * 2, false);
    if (hole) { const h = new THREE.Path(); h.absarc(0, 0, hole, 0, Math.PI * 2, true); shape.holes.push(h); }
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 4, curveSegments: 160 });
    geo.rotateX(-Math.PI / 2);
    // remap UVs to 0..1 across the stage so the circular brush map lines up
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * UV_R) + 0.5, -p.getZ(i) / (2 * UV_R) + 0.5);
    const m = new THREE.Mesh(geo, [faceMat, polished]); // face, then bevel
    m.position.y = y;
    m.userData.mats = [faceMat, polished];
    stage.add(m);
    return m;
  }
  disc(3.2, 0.2, 0, satin);
  disc(2.05, 0.07, 0.23, darkSatin);
  const RING_COLOR = new THREE.Color('#4d82ff');
  const ringMat = new THREE.MeshBasicMaterial({ color: RING_COLOR.clone().multiplyScalar(0.3) });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(3.27, 0.016, 8, 220), ringMat);
  ring1.rotation.x = Math.PI / 2; ring1.position.y = 0.12; stage.add(ring1);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.01, 8, 200), ringMat);
  ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.3; stage.add(ring2);
  scene.add(stage);
  const STAGE_TOP = 0.33;

  // floor + glow pool
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.3, 96),
    new THREE.MeshStandardMaterial({ color: '#06080f', metalness: 0.7, roughness: 0.5 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  })();
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({
    map: glowTex, color: new THREE.Color(0.25, 0.45, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.02; scene.add(pool);

  // ---------- volumetric light beam ----------
  const BEAM_H = 16;
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0.35, 0.55, 1.0) }, uStrength: { value: 0.55 } },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vV; varying float vH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        vH = position.y / ${BEAM_H.toFixed(1)} + 0.5;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uStrength;
      varying vec3 vN; varying vec3 vV; varying float vH;
      void main() {
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        float a = f * mix(1.0, 0.15, vH) * smoothstep(0.0, 0.05, vH);
        gl_FragColor = vec4(uColor * a * uStrength, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 2.4, BEAM_H, 64, 1, true), beamMat);
  beam.position.y = BEAM_H / 2 + 0.05; scene.add(beam);

  // dust drifting up through the beam
  const DUST = isMobile ? 200 : 420;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * 2.2;
    dustPos.set([Math.cos(a) * rr, Math.random() * 12, Math.sin(a) * rr], i * 3);
  }
  const dotTex = makeDot();
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    size: 0.045, map: dotTex, color: new THREE.Color(0.6, 0.75, 1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  scene.add(dust);

  // stars above the open top of the shaft
  {
    const N = isMobile ? 1400 : 2800;
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection(); v.y = Math.abs(v.y) * 0.9 + 0.1; v.normalize().multiplyScalar(150 + Math.random() * 60);
      p.set([v.x, v.y + SHAFT_TOP * 0.6, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.1, map: dotTex, color: '#cfdcff', transparent: true, depthWrite: false })));
  }

  // ---------- low fog around the stage ----------
  const fogMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uColor: { value: new THREE.Color(0.05, 0.09, 0.26) }, uOpacity: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpacity; uniform vec3 uColor; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        float k = fbm(vUv * vec2(3.0, 1.6) + vec2(uTime * 0.04, -uTime * 0.015));
        float v = 1.0 - smoothstep(0.02, 0.85, vUv.y);
        float e = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float a = v * e * (0.35 + 0.9 * k) * uOpacity;
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const fogs = [[0, 1.3, 1.0], [0.3, 1.1, 2.0], [-0.2, 1.4, -1.0]].map(([x, h, z]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, h * 2), fogMat);
    m.position.set(x, h - 0.05, z); scene.add(m); return m;
  });

  // ---------- the figure: animated, built from code ----------
  const fig = await createFigure(U);
  fig.root.position.y = STAGE_TOP;
  fig.shadow.position.y = STAGE_TOP;
  scene.add(fig.root, fig.shadow);
  // drawn after the fog so the haze never washes the figure out
  fig.root.traverse((o) => { o.renderOrder = 5; });
  fig.mats.forEach((m) => { m.transparent = true; });
  // light for the figure: soft key from the beam above, cool rim from the wall of screens
  const key = new THREE.DirectionalLight('#dfe6ff', 1.6); key.position.set(1.5, 7, 4); scene.add(key);
  const rim = new THREE.DirectionalLight('#5d8cff', 2.6); rim.position.set(-1, 3, -6); scene.add(rim);
  setProgress(70);
  fogs.forEach((f) => (f.renderOrder = 3));

  // ---------- the four project screens ----------
  const FEAT_W = 3.6, FEAT_H = 2.25;
  const featGeo = bentPlane(FEAT_W, FEAT_H, R, 24);
  const FEAT_SLOTS = [[-0.62, 2.0], [-0.2, 3.35], [0.22, 2.0], [0.64, 3.35]]; // angle offset from front, height
  // real footage plays inside the Nabz and OotaPass screens (muted, looping, only while in view)
  const makeVideo = (src) => {
    const v = document.createElement('video');
    Object.assign(v, { src, muted: true, loop: true, playsInline: true, preload: 'metadata' }); // load only when needed
    v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
    const t = new THREE.VideoTexture(v); t.colorSpace = THREE.SRGBColorSpace;
    return { el: v, tex: t };
  };
  const VIDEOS = { 1: makeVideo('./nabz.mp4'), 2: makeVideo('./oota.mp4') };
  const VIDEO_RECT = new THREE.Vector4(0.025, 0.156, 0.975, 0.89); // where the video sits inside the frame (uv)
  await new Promise((res) => { const im = new Image(); im.onload = () => { setRewiredPhoto(im); res(); }; im.onerror = res; im.src = './rewired.jpg'; });
  const features = FEAT_SLOTS.map(([dphi, y], i) => {
    const frameTex = makeFeature(i);
    const vid = VIDEOS[i];
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: frameTex }, vid: { value: vid ? vid.tex : frameTex }, uRect: { value: VIDEO_RECT }, uVideo: { value: 0 },
        uPower: U.uPower, uBlueprint: U.uBlueprint, uFocus: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map; uniform sampler2D vid; uniform vec4 uRect; uniform float uVideo;
        uniform float uPower, uBlueprint, uFocus, uFlash; varying vec2 vUv;
        void main(){
          vec3 col = texture2D(map, vUv).rgb;
          vec2 r = (vUv - uRect.xy) / (uRect.zw - uRect.xy);
          if (uVideo > 0.5 && r.x > 0.0 && r.x < 1.0 && r.y > 0.0 && r.y < 1.0) col = texture2D(vid, r).rgb;
          float on = smoothstep(0.3, 0.7, uPower);
          col *= mix(0.5, 0.92, uFocus) * on;
          float d = min(min(vUv.x, 1.0 - vUv.x) * 1.6, min(vUv.y, 1.0 - vUv.y));
          float rim = 1.0 - smoothstep(0.0, 0.008, d);
          col += vec3(0.5, 0.7, 1.6) * rim * (0.6 + 1.6 * uFocus + 5.0 * uFlash) * on;
          col += vec3(0.25, 0.4, 1.0) * uFlash * 0.5;
          vec2 g = abs(fract(vUv * vec2(16.0, 10.0)) - 0.5);
          vec3 bp = vec3(0.35, 0.62, 1.0) * (rim * 2.0 + step(0.46, max(g.x, g.y)) * 0.2);
          gl_FragColor = vec4(mix(col, bp, uBlueprint), 1.0);
        }`,
      side: THREE.DoubleSide, transparent: true, // drawn last, over the beam and fog
    });
    mat.uniforms.map.value.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const m = new THREE.Mesh(featGeo, mat);
    m.renderOrder = 4;
    scene.add(m);
    return { mesh: m, dphi, y, mat, focus: 0, goal: 0, flash: 0, video: vid && vid.el };
  });
  const slotPos = (i, out) => {
    const phi = Math.PI + features[i].dphi;
    return out.set(Math.sin(phi) * (R - 0.35), features[i].y, Math.cos(phi) * (R - 0.35));
  };
  // light streak that trails a screen as it tears out of the wall
  const streak = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.05, 1, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.8, 3.0), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  streak.renderOrder = 6; scene.add(streak);
  // soft spotlight that follows me around the stage
  const spot = new THREE.SpotLight('#cfe0ff', 40, 12, 0.32, 0.85, 1.4);
  spot.position.set(0, 7, 1.5); scene.add(spot, spot.target);
  // my name, floating in the shaft: the camera dives through it
  const nameMesh = (() => {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 760;
    const g = c.getContext('2d');
    g.font = '800 250px Unbounded, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(80,130,255,0.75)'; g.shadowBlur = 24;
    g.fillText('DEBANGSHU', 1024, 320); g.fillText('BANERJEE', 1024, 600);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 760 / 2048), new THREE.MeshBasicMaterial({
      map: t, transparent: true, depthWrite: false, color: new THREE.Color(0.86, 0.9, 1.0) }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, 13, -0.5); m.renderOrder = 7;
    scene.add(m); return m;
  })();
  document.body.classList.add('name3d');
  setProgress(85);

  // ---------- post: HDR + MSAA → bloom → ACES → film grain ----------
  const rt = new THREE.WebGLRenderTarget(innerWidth * pixelRatio, innerHeight * pixelRatio, { type: THREE.HalfFloatType, samples: isMobile ? 2 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(innerWidth, innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.35, 0.95); // high threshold: glints only
  composer.addPass(bloom);
  composer.addPass(new OutputPass()); // tone mapping (ACES) + sRGB
  const film = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.04 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse; uniform float uTime, uGrain; varying vec2 vUv;
      float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 c = vUv - 0.5; float r = dot(c, c);
        vec2 off = c * r * 0.012;
        vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
        col *= 1.0 - smoothstep(0.12, 0.55, r) * 0.55;
        col += (rand(vUv * 1000.0 + fract(uTime)) - 0.5) * uGrain;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  composer.addPass(film);

  // ---------- camera script ----------
  // Each section of the page names a shot. Positions are in metres-ish.
  const SHOTS = {
    top:   { pos: [0, 25, 3.2],     target: [0, 0.6, -0.6], up: [0, 0, -1], fov: 52, spin: 0.28,  ts: 1,      focus: [0, 0, 0, 0] },
    dive:  { pos: [0, 7.5, 5.4],    target: [0, 2.2, -4],   up: [0, 1, 0],  fov: 50, spin: 0.14, ts: 1,      focus: [0, 0, 0, 0] },
    w1:    { pos: [0.5, 1.9, 5.4], target: [0, 2.7, -7],   up: [0, 1, 0],  fov: 44, spin: 0.05, ts: 1 / 12, focus: [1, 0, 0, 0] },
    w2:    { pos: [-1.9, 2.0, 5.0], target: [0.7, 2.8, -7], up: [0, 1, 0], fov: 44, spin: 0.05, ts: 1 / 12, focus: [0, 1, 0, 0] },
    w3:    { pos: [2.0, 1.9, 5.0],  target: [-0.7, 2.7, -7], up: [0, 1, 0], fov: 44, spin: 0.05, ts: 1 / 12, focus: [0, 0, 1, 0] },
    w4:    { pos: [0, 2.2, 5.6],    target: [0, 2.9, -7],   up: [0, 1, 0],  fov: 44, spin: 0.05, ts: 1 / 12, focus: [0, 0, 0, 1] },
    about: { pos: [0.3, 1.4, 2.0],  target: [0, 30, -3.2],  up: [0, 0, -1], fov: 64, spin: 0.22, ts: 1,      focus: [0, 0, 0, 0] },
    out:   { pos: [0, 23, 3.0],     target: [0, 0.6, -0.6], up: [0, 0, -1], fov: 56, spin: 0.36, ts: 1,      focus: [0, 0, 0, 0] },
  };
  for (const k in SHOTS) {
    const s = SHOTS[k];
    s.pos = V(s.pos); s.target = V(s.target); s.up = V(s.up);
  }
  const sections = [...document.querySelectorAll('main > section')];
  let cues = [];
  function buildCues() {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    cues = [];
    for (const s of sections) {
      const shot = SHOTS[s.dataset.cue];
      const top = s.offsetTop, h = s.offsetHeight;
      cues.push({ at: clamp01(top / max), shot, el: s });
      if (h > innerHeight * 1.25) cues.push({ at: clamp01((top + h - innerHeight * 1.1) / max), shot, el: s });
    }
    cues.sort((a, b) => a.at - b.at);
  }
  buildCues();

  // what the camera is easing toward, and where it is now
  const want = { pos: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(), fov: 50, spin: 0, ts: 1, focus: [0, 0, 0, 0] };
  const cur = { pos: SHOTS.top.pos.clone().add(new THREE.Vector3(0, 12, 0)), target: SHOTS.top.target.clone(), up: SHOTS.top.up.clone(), fov: 52, spin: 0.5, ts: 1, focus: [0, 0, 0, 0] };

  function sample(p) {
    let i = 0;
    while (i < cues.length - 2 && p > cues[i + 1].at) i++;
    const a = cues[i], b = cues[i + 1] || a;
    const span = b.at - a.at;
    const t = span > 0 ? smoother(clamp01((p - a.at) / span)) : 0;
    const A = a.shot, B = b.shot;
    want.pos.lerpVectors(A.pos, B.pos, t);
    want.target.lerpVectors(A.target, B.target, t);
    want.up.lerpVectors(A.up, B.up, t).normalize();
    want.fov = A.fov + (B.fov - A.fov) * t;
    want.spin = A.spin + (B.spin - A.spin) * t;
    want.ts = A.ts + (B.ts - A.ts) * t;
    for (let k = 0; k < 4; k++) want.focus[k] = A.focus[k] + (B.focus[k] - A.focus[k]) * t;
    return t < 0.5 ? a.el : b.el;
  }

  // ---------- input: cursor + phone tilt ----------
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => {
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = (e.clientY / innerHeight) * 2 - 1;
  }, { passive: true });
  function enableTilt() {
    const on = () => addEventListener('deviceorientation', (e) => {
      if (e.gamma == null) return;
      mouse.x = Math.max(-1, Math.min(1, e.gamma / 30));
      mouse.y = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
    });
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        DeviceOrientationEvent.requestPermission().then((r) => r === 'granted' && on()).catch(() => {});
      } else if (isMobile) on();
    } catch (e) { /* not allowed here: fine */ }
  }

  // ---------- blueprint mode ----------
  const bpMat = new THREE.MeshBasicMaterial({ color: '#5f9bff', wireframe: true, transparent: true, opacity: 0.55 });
  let blueprint = false;
  function setBlueprint(on) {
    blueprint = on;
    document.body.classList.toggle('blueprint', on);
    $('#bp').setAttribute('aria-pressed', String(on));
    stage.children.forEach((m) => { if (m.userData.mats) m.material = on ? bpMat : m.userData.mats; });
    fig.setBlueprint(on);
    floor.visible = !on; pool.visible = !on; wall.visible = !on;
    sound.tick(on ? 1800 : 3200, 0.4);
  }
  $('#bp').addEventListener('click', () => setBlueprint(!blueprint));
  addEventListener('keydown', (e) => {
    if ((e.key === 'b' || e.key === 'B') && !e.metaKey && !e.ctrlKey && entered) setBlueprint(!blueprint);
  });

  // callouts with leader lines, in two clean columns
  const labelsEl = $('#labels'), leaders = $('#leaders');
  const callouts = [
    { p: new THREE.Vector3(0, STAGE_TOP + 1.6, 0), t: 'Figure', s: 'Modelled and rigged in Blender, 19 bones moved in code' },
    { p: new THREE.Vector3(3.2, 0.2, 0.4), t: 'Stage', s: 'Extruded rings, brushed metal, 0.03 m bevel' },
    { p: new THREE.Vector3(-4.6, 4.2, -5.4), t: 'Screens', s: `${count} instances, 1 draw call` },
    { p: new THREE.Vector3(0, 9, 0), t: 'Light', s: 'Studio baked into the environment + a light beam' },
  ];
  callouts.forEach((c) => {
    c.el = document.createElement('div'); c.el.className = 'lbl';
    c.el.innerHTML = `<b></b><span></span>`;
    c.el.querySelector('b').textContent = c.t; c.el.querySelector('span').textContent = c.s;
    labelsEl.appendChild(c.el);
    c.line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    c.dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.dot.setAttribute('r', '3');
    leaders.append(c.line, c.dot);
  });
  const tmpV = new THREE.Vector3();
  function drawCallouts() {
    const W = innerWidth, H = innerHeight;
    const cols = { left: [], right: [] };
    for (const c of callouts) {
      tmpV.copy(c.p).project(camera);
      c.vis = tmpV.z < 1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1;
      c.sx = (tmpV.x * 0.5 + 0.5) * W; c.sy = (-tmpV.y * 0.5 + 0.5) * H;
      if (c.vis) (c.sx < W / 2 ? cols.left : cols.right).push(c);
      c.el.style.display = c.vis ? '' : 'none';
      c.line.style.display = c.dot.style.display = c.vis ? '' : 'none';
    }
    const lw = W < 760 ? 160 : 230;
    for (const side of ['left', 'right']) {
      const list = cols[side].sort((a, b) => a.sy - b.sy);
      let y = 90;
      for (const c of list) {
        const ly = Math.max(y, Math.min(H - 140, c.sy - 30));
        y = ly + 84;
        const lx = side === 'left' ? Math.max(16, W * 0.04) : W - Math.max(16, W * 0.04) - lw;
        c.el.style.transform = `translate(${lx}px, ${ly}px)`;
        const ax = side === 'left' ? lx + lw : lx;
        c.line.setAttribute('x1', ax); c.line.setAttribute('y1', ly + 26);
        c.line.setAttribute('x2', c.sx); c.line.setAttribute('y2', c.sy);
        c.dot.setAttribute('cx', c.sx); c.dot.setAttribute('cy', c.sy);
      }
    }
  }

  // ---------- reveals driven by scroll position (not observers) ----------
  const reveals = [...document.querySelectorAll('[data-r]')];
  function updateReveals() {
    const lim = innerHeight * 0.98;
    for (const el of reveals) {
      if (el.classList.contains('in')) continue;
      const r = el.getBoundingClientRect();
      if (r.top < lim && r.bottom > 0) el.classList.add('in');
    }
  }

  // ---------- loader: Enter starts a short power-on sequence ----------
  let entered = false, intro = -1, power = 0;
  const enterBtn = $('#enter');
  enterBtn.addEventListener('click', () => enter(true));
  $('#skip').addEventListener('click', () => enter(false));
  addEventListener('keydown', (e) => { if (e.key === 'Enter' && !entered && !enterBtn.disabled && document.activeElement !== $('#skip')) enter(true); });

  function enter(withSound) {
    if (entered || enterBtn.disabled) return;
    entered = true; intro = 0;
    $('#loader').classList.add('gone');
    if (withSound) { sound.start(); sound.setMuted(false); sound.powerUp(); enableTilt(); }
    else sound.setMuted(true);
    setSoundUI(withSound);
    Object.values(VIDEOS).forEach(({ el }) => el.play().then(() => el.pause()).catch(() => {})); // unlock playback inside the click
    setTimeout(() => { document.body.classList.remove('locked'); buildCues(); }, reduced ? 200 : 2300);
  }

  function setSoundUI(on) {
    const b = $('#snd');
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('.snd-txt').textContent = on ? 'Sound on' : 'Sound off';
  }
  $('#snd').addEventListener('click', () => {
    const on = $('#snd').getAttribute('aria-pressed') !== 'true';
    if (on) sound.start();
    sound.setMuted(!on); setSoundUI(on);
    if (on) sound.tick();
  });
  document.querySelectorAll('.btn, .links a').forEach((a) => a.addEventListener('pointerenter', () => sound.tick(3400, 0.18)));
  $('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText('banerjeedebangshu05@gmail.com'); $('#copy').textContent = 'Copied ✓'; }
    catch (e) { $('#copy').textContent = 'Copy failed. Select the address above'; }
    setTimeout(() => ($('#copy').textContent = 'Copy email'), 2200);
  });

  // ---------- compile every shader behind the loader (no hitching later) ----------
  camera.position.copy(cur.pos); camera.lookAt(cur.target);
  try { await renderer.compileAsync(scene, camera); } catch (e) { /* older browsers: compiles on first frame */ }
  composer.render();
  setProgress(100);
  enterBtn.disabled = false;
  $('#ld-label').textContent = 'The room is ready';
  $('#ld-pct').textContent = 'Ready';

  // ---------- resize ----------
  function fitName() {
    const d = 25 - 13, w = 2 * d * Math.tan(THREE.MathUtils.degToRad((52 + (camera.aspect < 0.9 ? 10 : 0)) / 2)) * camera.aspect;
    const s2 = Math.min(10, w * 0.86); nameMesh.scale.set(s2, s2, 1);
  }
  fitName();
  function resize() {
    fitName();
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    bloom.setSize(innerWidth, innerHeight);
    buildCues();
  }
  addEventListener('resize', resize);
  new ResizeObserver(() => buildCues()).observe(document.body);

  // ---------- adaptive quality ----------
  let fpsAcc = 0, fpsFrames = 0, fpsTimer = 0, bloomOn = true;
  function adapt(dt) {
    fpsAcc += dt; fpsFrames++; fpsTimer += dt;
    if (fpsTimer < 2) return;
    const fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; fpsTimer = 0;
    if (fps < 40) {
      if (pixelRatio > 1) {
        pixelRatio = Math.max(1, pixelRatio - 0.25);
        renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio); resize();
      } else if (bloomOn) { bloom.enabled = false; bloomOn = false; }
    }
  }

  // ---------- the loop: one clock drives everything ----------
  let last = performance.now(), time = 0, spin = 0, lastEl = null;
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), upv = new THREE.Vector3();
  const tgtPos = new THREE.Vector3(), basePos = new THREE.Vector3();
  const baseQ = new THREE.Quaternion(), tgtQ = new THREE.Quaternion(), m4 = new THREE.Matrix4(), tiltQ = new THREE.Quaternion(), eul = new THREE.Euler();
  const hudFill = $('#hud-fill'), hudName = $('#hud-name');
  const chore = { key: '', chosen: -1, t: -1, wait: 0, slot: new THREE.Vector3() };

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = Math.min(0.5, (now - last) / 1000); last = now;
    const dt = Math.min(0.05, rawDt);

    // power-on: rings ignite, the beam fires, then screens light up in a wave
    let ignite = 0, beamFlash = 0;
    if (intro >= 0) {
      intro += rawDt;
      const T = reduced ? 0.3 : 1;
      ignite = clamp01(intro / (0.35 * T));
      beamFlash = intro > 0.4 * T ? Math.exp(-(intro - 0.4 * T) * 3) * 0.7 : 0;
      power = easeInOut(clamp01((intro - 0.45 * T) / (2.2 * T)));
    } else power = 0;
    ringMat.color.copy(RING_COLOR).multiplyScalar(0.3 + 6.7 * ignite);
    U.uPower.value = power;

    // scroll → shot
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const p = entered ? clamp01(scrollY / max) : 0;
    const el = sample(p);
    if (el !== lastEl) {
      if (lastEl) sound.tick();
      lastEl = el;
      const idx = sections.indexOf(el);
      hudName.textContent = `${String(idx).padStart(2, '0')} · ${el.dataset.name}`;
    }
    hudFill.style.transform = `scaleX(${p})`;

    // ease toward the shot
    const k = 1 - Math.exp(-dt * (reduced ? 10 : intro >= 0 && intro < 2.5 ? 1.6 : 2.8));
    cur.pos.lerp(want.pos, k); cur.target.lerp(want.target, k); cur.up.lerp(want.up, k).normalize();
    cur.fov += (want.fov - cur.fov) * k; cur.spin += (want.spin - cur.spin) * (1 - Math.exp(-dt * 0.9)); // the vortex changes speed gently cur.ts += (want.ts - cur.ts) * k;
    for (let i = 0; i < 4; i++) cur.focus[i] += (want.focus[i] - cur.focus[i]) * k;

    // one clock; slow motion is one multiply
    const ts = reduced ? 0.3 : cur.ts;
    time += dt * Math.max(ts, 0.12);
    spin += dt * cur.spin * (reduced ? 0.2 : 1);
    U.uTime.value = time; U.uSpin.value = spin;

    // cursor: rotates the studio and nudges the camera
    mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 3));
    U.uMouse.value.set(mouse.x, -mouse.y); U.uAspect.value = camera.aspect;
    sound.drone && sound.setIntensity(Math.min(1, Math.abs(scrollY - (frame.lastY || 0)) / 40)); frame.lastY = scrollY;
    mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 3));
    scene.environmentRotation.set(mouse.sy * 0.45, -mouse.sx * 0.8, 0);

    camera.up.copy(cur.up);
    camera.position.copy(cur.pos);
    camera.lookAt(cur.target);
    camera.getWorldDirection(fwd);
    right.crossVectors(fwd, camera.up).normalize();
    upv.crossVectors(right, fwd).normalize();
    camera.position.addScaledVector(right, mouse.sx * 0.18 + Math.sin(time * 0.31) * 0.04).addScaledVector(upv, -mouse.sy * 0.12 + Math.sin(time * 0.23) * 0.03); // hand-held sway
    camera.lookAt(cur.target);
    const mobileShift = camera.aspect < 0.9 ? 10 : 0;
    camera.fov = cur.fov + mobileShift; camera.updateProjectionMatrix();

    fogs.forEach((f) => f.rotation.set(0, Math.atan2(camera.position.x - f.position.x, camera.position.z - f.position.z), 0));
    fogMat.uniforms.uOpacity.value = 0.22 * (1 - U.uBlueprint.value * 0.8);
    beamMat.uniforms.uStrength.value = (0.02 + 0.06 * ignite + 0.16 * power + beamFlash) * (1 - U.uBlueprint.value * 0.7);

    // dust rises on the shared clock
    const dp = dustGeo.attributes.position;
    for (let i = 0; i < DUST; i++) {
      let y = dp.getY(i) + dt * Math.max(ts, 0.12) * (0.15 + (i % 7) * 0.03);
      if (y > 12) y = 0.2;
      dp.setY(i, y);
    }
    dp.needsUpdate = true;

    // project screens: from their slot on the wall to "in front of you"
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const narrow = camera.aspect < 0.9;
    const frac = narrow ? 0.9 : 0.46; // frame by size: the panel fills this share of the screen width
    const d = Math.max(1.2, FEAT_W / (2 * frac * tanH * camera.aspect));
    const halfW = d * tanH * camera.aspect, halfH = d * tanH;
    tgtPos.copy(camera.position).addScaledVector(fwd, d)
      .addScaledVector(right, narrow ? 0 : halfW * 0.4)
      .addScaledVector(upv, narrow ? halfH * 0.5 : halfH * 0.22);
    m4.makeBasis(right, upv, fwd.clone().negate());
    tgtQ.setFromRotationMatrix(m4);
    eul.set(mouse.sy * 0.08, mouse.sx * 0.12, 0); tiltQ.setFromEuler(eul); tgtQ.multiply(tiltQ);

    // ---- choreography: the figure walks over, looks up, reaches, and pulls the screen out ----
    const a = el.dataset.focus !== undefined ? Number(el.dataset.focus) : -1;
    const key = a >= 0 ? 'w' + a : el.dataset.cue;
    if (key !== chore.key) {
      chore.key = key; chore.chosen = a; chore.t = -1; chore.wait = 0;
      features.forEach((f) => (f.goal = 0));
      fig.st.reachGoal = 0; fig.st.pullGoal = 0; fig.st.faceTarget = null;
      if (a >= 0) {
        slotPos(a, chore.slot);
        const phi = Math.PI + features[a].dphi;
        fig.walkTo(Math.sin(phi) * 1.1, Math.cos(phi) * 1.1);
        fig.st.faceTarget = chore.slot.clone();
        fig.st.look.copy(chore.slot); fig.st.lookWGoal = 1;
      } else if (key === 'dive') { fig.walkTo(0, -0.3); fig.st.look.set(0, 5, -7); fig.st.lookWGoal = 0.7; }
      else if (key === 'about') { fig.walkTo(0.2, 0.4); fig.st.look.set(0, 30, -1); fig.st.lookWGoal = 1; }
      else { fig.walkTo(0, 0.1); fig.st.look.set(0, 22, -1.5); fig.st.lookWGoal = 0.85; }
    }
    if (chore.chosen >= 0) {
      const f = features[chore.chosen];
      chore.wait += rawDt;
      if (chore.t < 0 && (fig.arrived() || chore.wait > 2.6)) chore.t = 0;
      if (chore.t >= 0) {
        const before = chore.t;
        chore.t += rawDt;
        fig.st.reachTarget.copy(chore.slot);
        if (chore.t < 0.85) fig.st.reachGoal = 1;                 // reach up for it
        if (before < 0.85 && chore.t >= 0.85) {                   // grab and pull
          fig.st.pullGoal = 1; f.goal = 1; f.flash = 1; sound.thump(); sound.whoosh();
        }
        if (chore.t > 0.85) { fig.st.look.lerp(f.mesh.position, 0.08); fig.st.lookWGoal = 0.6; }
        if (chore.t > 1.9) { fig.st.reachGoal = 0; fig.st.pullGoal = 0; } // let the arm drop
      }
    }
    fig.update(dt, time, reduced);

    let maxFocus = 0, flashing = null;
    for (let i = 0; i < 4; i++) {
      const f = features[i];
      f.focus += (f.goal - f.focus) * (1 - Math.exp(-dt * 3));
      f.flash *= Math.exp(-dt * 2.2); f.mat.uniforms.uFlash.value = f.flash;
      maxFocus = Math.max(maxFocus, f.focus);
      if (f.flash > 0.02 && (!flashing || f.flash > flashing.flash)) flashing = f;
      slotPos(i, basePos);
      const phi = Math.PI + f.dphi;
      baseQ.setFromEuler(eul.set(0, phi + Math.PI, 0));
      const t = easeInOut(clamp01(f.focus));
      f.mesh.position.lerpVectors(basePos, tgtPos, t);
      f.mesh.quaternion.slerpQuaternions(baseQ, tgtQ, t);
      f.mat.uniforms.uFocus.value = t;
      f.mat.depthTest = t < 0.5; // once it is flying to you, it draws over the room
    }
    // streak from the wall slot to where the screen is now
    if (flashing) {
      const i = features.indexOf(flashing); slotPos(i, basePos);
      const dir = new THREE.Vector3().subVectors(flashing.mesh.position, basePos);
      const len = dir.length();
      streak.position.copy(basePos).addScaledVector(dir, 0.5);
      streak.scale.set(1, Math.max(0.01, len), 1);
      streak.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      streak.material.opacity = Math.min(1, flashing.flash * 1.4);
    } else streak.material.opacity = 0;
    U.uDim.value += (maxFocus - U.uDim.value) * (1 - Math.exp(-dt * 4));
    spot.target.position.set(fig.st.pos.x, STAGE_TOP + 0.9, fig.st.pos.y);
    spot.position.set(fig.st.pos.x * 0.6, 7, fig.st.pos.y + 1.5);
    spot.intensity = 16 * power * (1 - U.uBlueprint.value);
    nameMesh.material.opacity = (1 - U.uBlueprint.value) * clamp01((camera.position.y - 13.4) / 3);
    // each clip only plays while its screen is out
    for (const fv of features) {
      if (!fv.video) continue;
      fv.mat.uniforms.uVideo.value = fv.video.readyState >= 2 ? 1 : 0;
      if (fv.focus > 0.05 && fv.video.paused) fv.video.play().catch(() => {});
      else if (fv.focus <= 0.05 && !fv.video.paused) fv.video.pause();
    }

    // blueprint fades in smoothly
    U.uBlueprint.value += ((blueprint ? 1 : 0) - U.uBlueprint.value) * (1 - Math.exp(-dt * 6));
    if (blueprint) drawCallouts();

    if (entered && (intro > 1.4 || reduced)) updateReveals(); // text arrives after the room powers on
    film.uniforms.uTime.value = now / 1000;
    composer.render();
    adapt(dt);
  }
  requestAnimationFrame(frame);
}

// ---------- helpers ----------
function setProgress(n) {
  const el = document.getElementById('ld-pct');
  if (el) el.textContent = `Loading ${n}%`;
}

// No WebGL: keep the page fully readable
function setupPageOnly() {
  document.getElementById('loader').classList.add('gone');
  document.body.classList.remove('locked');
  document.querySelectorAll('[data-r]').forEach((el) => el.classList.add('in'));
  document.getElementById('count').textContent = '720';
}
