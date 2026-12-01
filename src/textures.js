// Every image on the screens is drawn here with Canvas 2D at load time.
// No image files: just shapes and text, turned into textures.
import * as THREE from 'three';

const DISPLAY = '"Unbounded", system-ui, sans-serif';
const SERIF = '"Instrument Serif", Georgia, serif';
const SANS = '"Inter", system-ui, sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, monospace';

// Small seeded random so the screens look the same on every visit
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

// ---------- the wall of small screens (one atlas, many tiles) ----------
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 6;
const TW = 512, TH = 340;

const CODE = [
  ['@app.route("/upload", methods=["POST"])', 'def upload():', '    img = request.files["report"]', '    values = read_report(img)', '    level = triage(values)', '    db.save(values, level)', '    return jsonify(level=level)'],
  ['CREATE TABLE reports (', '  id INTEGER PRIMARY KEY,', '  patient TEXT NOT NULL,', '  level TEXT CHECK(level IN', '    ("urgent","watch","routine")),', '  created_at TIMESTAMP', ');'],
  ['def triage(v):', '    for rule in RULES:', '        if rule.hits(v):', '            return rule.level', '    return "routine"', '', '# rules, not the AI, decide'],
  ['const cues = [', '  { id: "top",  at: 0 },', '  { id: "dive", at: .14 },', '  { id: "nabz", at: .36 },', '];', 'engine.play(cues)', ''],
  ['int lo = 0, hi = n - 1;', 'while (lo < hi) {', '  int s = a[lo] + a[hi];', '  if (s == t) return 1;', '  s < t ? lo++ : hi--;', '}', '// two pointers, day 14'],
];
const WORDS = ['BUILD', 'SHIP IT', 'C1CORE', '1ST', 'TRIAGE', 'DSA DAILY', 'FLASK', 'ONE DAY'];

function tileCode(g, r, i) {
  g.fillStyle = '#0b0f1a'; g.fillRect(0, 0, TW, TH);
  g.fillStyle = '#121a2c'; g.fillRect(0, 0, TW, 30);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.arc(20 + k * 18, 15, 5, 0, 7); g.fill(); });
  g.font = `500 17px ${MONO}`;
  const lines = CODE[i % CODE.length];
  const pal = ['#7fb4ff', '#c7d2fe', '#7ee0c3', '#ffb86b', '#e2e8f0'];
  lines.forEach((l, k) => {
    g.fillStyle = '#3b4a6b'; g.fillText(String(k + 1).padStart(2, ' '), 14, 66 + k * 34);
    g.fillStyle = pal[(k + i) % pal.length]; g.fillText(l, 50, 66 + k * 34);
  });
}

function tileTerminal(g, r, i) {
  g.fillStyle = '#05070c'; g.fillRect(0, 0, TW, TH);
  g.font = `500 18px ${MONO}`;
  const lines = i % 2
    ? ['$ python app.py', ' * Serving Flask app "nabz"', ' * Running on :5000', 'POST /upload  200', 'triage → URGENT', 'triage → routine', 'triage → watch', '█']
    : ['$ npm run build', 'vite v7  building…', '✓ 31 modules', 'dist/index.js  168 kB', '✓ built in 1.9s', '$ git push', 'deployed ✓', '█'];
  lines.forEach((l, k) => {
    g.fillStyle = l.includes('URGENT') ? '#ff6b5a' : l.startsWith('$') ? '#7ee0c3' : '#9fb0d0';
    g.fillText(l, 22, 42 + k * 38);
  });
}

function tileBars(g, r, i) {
  const light = i % 2 === 0;
  g.fillStyle = light ? '#eef2fb' : '#0d1424'; g.fillRect(0, 0, TW, TH);
  g.fillStyle = light ? '#0d1424' : '#e2e8f0';
  g.font = `600 20px ${SANS}`; g.fillText(i % 3 ? 'Build log' : 'Triage queue', 26, 44);
  g.font = `400 14px ${SANS}`; g.globalAlpha = 0.6; g.fillText('sample data', 26, 66); g.globalAlpha = 1;
  const n = 14;
  for (let k = 0; k < n; k++) {
    const h = 40 + r() * 190;
    g.fillStyle = k === n - 3 ? '#ff6b3d' : light ? '#2f6bff' : '#5b8cff';
    roundRect(g, 26 + k * 33, TH - 30 - h, 22, h, 4); g.fill();
  }
}

function tileWord(g, r, i) {
  const bgs = ['#2f6bff', '#f4f1ea', '#0a0d16', '#ff5a1f', '#dfe7ff', '#111827'];
  const bg = bgs[i % bgs.length];
  g.fillStyle = bg; g.fillRect(0, 0, TW, TH);
  const dark = ['#f4f1ea', '#dfe7ff'].includes(bg);
  g.fillStyle = dark ? '#0a0d16' : '#ffffff';
  const w = WORDS[i % WORDS.length];
  let size = 96;
  g.font = `800 ${size}px ${DISPLAY}`;
  while (g.measureText(w).width > TW - 60) { size -= 4; g.font = `800 ${size}px ${DISPLAY}`; }
  g.fillText(w, 30, TH / 2 + size * 0.36);
  g.font = `500 14px ${MONO}`; g.globalAlpha = 0.7;
  g.fillText('github.com/dab1704', 30, TH - 24); g.globalAlpha = 1;
}

function tileUI(g, r, i) {
  const light = i % 3 !== 0;
  g.fillStyle = light ? '#f7f8fb' : '#0e1220'; g.fillRect(0, 0, TW, TH);
  g.fillStyle = light ? '#e6e9f2' : '#1a2036'; g.fillRect(0, 0, TW, 44);
  g.fillStyle = '#2f6bff'; roundRect(g, 18, 12, 64, 20, 10); g.fill();
  for (let k = 0; k < 3; k++) { g.fillStyle = light ? '#c9cfdd' : '#2b3352'; roundRect(g, 300 + k * 66, 17, 50, 10, 5); g.fill(); }
  g.fillStyle = light ? '#111827' : '#e5e7eb'; g.font = `700 30px ${SANS}`;
  g.fillText(['Upload a report', 'Surplus near you', 'Daily check-in'][i % 3], 24, 100);
  g.fillStyle = light ? '#9aa3b5' : '#4b5577';
  for (let k = 0; k < 2; k++) { roundRect(g, 24, 120 + k * 18, 300 - k * 90, 9, 4); g.fill(); }
  for (let k = 0; k < 3; k++) {
    g.fillStyle = light ? '#ffffff' : '#161c30';
    roundRect(g, 24 + k * 158, 176, 144, 130, 12); g.fill();
    g.fillStyle = ['#ff5a5a', '#ffb020', '#22c55e'][k];
    roundRect(g, 38 + k * 158, 192, 58, 20, 10); g.fill();
    g.fillStyle = light ? '#d5dae6' : '#2b3352';
    roundRect(g, 38 + k * 158, 232, 110, 10, 5); g.fill();
    roundRect(g, 38 + k * 158, 252, 80, 10, 5); g.fill();
  }
}

function tileOrb(g, r, i) {
  const hues = [[20, 40, 120], [10, 20, 60], [60, 20, 90], [0, 60, 110]];
  const [a, b, c] = hues[i % hues.length];
  g.fillStyle = `rgb(${a},${b},${c})`; g.fillRect(0, 0, TW, TH);
  for (let k = 0; k < 5; k++) {
    const x = r() * TW, y = r() * TH, rad = 80 + r() * 200;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, ['#6aa8ff', '#ff7a45', '#a78bfa', '#7ee0c3'][(k + i) % 4]);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
  }
  g.fillStyle = 'rgba(255,255,255,.9)'; g.font = `400 italic 40px ${SERIF}`;
  g.fillText(['real things', 'built fast', 'one problem', 'ship it'][i % 4], 28, TH - 34);
}

function tileWave(g, r, i) {
  g.fillStyle = '#070a12'; g.fillRect(0, 0, TW, TH);
  g.strokeStyle = i % 2 ? '#7ee0c3' : '#6aa8ff'; g.lineWidth = 3;
  for (let line = 0; line < 3; line++) {
    g.globalAlpha = 1 - line * 0.3; g.beginPath();
    for (let x = 0; x <= TW; x += 4) {
      const y = TH / 2 + Math.sin(x * 0.03 + line + i) * (50 - line * 12) * Math.sin(x * 0.006 + i);
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1; g.fillStyle = '#9fb0d0'; g.font = `500 15px ${MONO}`;
  g.fillText(i % 2 ? 'voice · 00:42' : 'signal · live', 22, 34);
}

const TILE_FNS = [tileCode, tileWord, tileUI, tileTerminal, tileOrb, tileBars, tileWave];

export function makeAtlas() {
  const c = document.createElement('canvas');
  c.width = TW * ATLAS_COLS; c.height = TH * ATLAS_ROWS;
  const g = c.getContext('2d');
  const r = rng(7);
  for (let i = 0; i < ATLAS_COLS * ATLAS_ROWS; i++) {
    g.save();
    g.translate((i % ATLAS_COLS) * TW, Math.floor(i / ATLAS_COLS) * TH);
    g.beginPath(); g.rect(0, 0, TW, TH); g.clip();
    TILE_FNS[i % TILE_FNS.length](g, r, Math.floor(i / TILE_FNS.length) * 2 + (i % 2));
    g.restore();
  }
  return toTexture(c);
}

// ---------- the four project screens ----------
const FW = 1600, FH = 1000;

function frame(g, bg) {
  g.fillStyle = bg; g.fillRect(0, 0, FW, FH);
}
function label(g, text, x, y, color) {
  g.font = `600 26px ${MONO}`; g.fillStyle = color; g.fillText(text, x, y);
}
function fitText(g, text, max, size, weight, family) {
  g.font = `${weight} ${size}px ${family}`;
  while (g.measureText(text).width > max && size > 10) { size -= 2; g.font = `${weight} ${size}px ${family}`; }
  return size;
}

// the winners photo for the Rewired screen (loaded in main.js before the textures are drawn)
let rewiredPhoto = null;
export function setRewiredPhoto(img) { rewiredPhoto = img; }

function featureRewired(g) {
  frame(g, '#0a0f1f');
  const gr = g.createRadialGradient(1250, 420, 0, 1250, 420, 640);
  gr.addColorStop(0, 'rgba(47,107,255,.5)'); gr.addColorStop(1, 'rgba(47,107,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, FW, FH);
  // photo on the left, cropped to fill
  const PX = 0, PW = 760;
  if (rewiredPhoto) {
    const iw = rewiredPhoto.width, ih = rewiredPhoto.height, s2 = Math.max(PW / iw, FH / ih);
    const sw = PW / s2, sh = FH / s2;
    g.drawImage(rewiredPhoto, (iw - sw) / 2, (ih - sh) / 2, sw, sh, PX, 0, PW, FH);
    const fade = g.createLinearGradient(PW - 160, 0, PW, 0);
    fade.addColorStop(0, 'rgba(10,15,31,0)'); fade.addColorStop(1, 'rgba(10,15,31,1)');
    g.fillStyle = fade; g.fillRect(PW - 160, 0, 160, FH);
  }
  const X = 820;
  label(g, "REWIRED · MASTERS' UNION", X, 110, '#8fb0ff');
  label(g, '19 NOV 2026', X, 150, '#8fb0ff');
  g.fillStyle = '#ffffff'; g.font = `800 300px ${DISPLAY}`; g.fillText('1st', X - 10, 430);
  g.font = `400 italic 72px ${SERIF}`; g.fillStyle = '#dbe5ff'; g.fillText('place, first hackathon.', X, 530);
  g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(X, 585, FW - X - 70, 2);
  g.font = `500 30px ${SANS}`; g.fillStyle = '#c9d5f5';
  g.fillText('Team C1CORE · Debangshu Banerjee (lead)', X, 650);
  g.fillText('Mayank Prakash · Aditya Shetkar', X, 698);
  g.fillText('Prakash Raj Gupta', X, 746);
  g.fillStyle = '#2f6bff'; roundRect(g, X, 812, FW - X - 70, 120, 26); g.fill();
  g.fillStyle = '#fff'; g.font = `600 28px ${SANS}`;
  g.fillText('Next: 1 of 6 finalists', X + 36, 860);
  g.fillText('Milky Way national final · Feb 2027', X + 36, 902);
}

// Nabz: a browser-window frame. The real recording of the live demo plays in the dark area (see main.js).
function featureNabz(g) {
  frame(g, '#0b0e18');
  g.fillStyle = '#151a2a'; g.fillRect(0, 0, FW, 96);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.arc(50 + k * 34, 48, 11, 0, 7); g.fill(); });
  g.fillStyle = '#0b0e18'; roundRect(g, 200, 24, 900, 48, 24); g.fill();
  g.fillStyle = '#9fb0d0'; g.font = `500 24px ${MONO}`; g.fillText('nabz-egua.onrender.com · synthetic reports', 232, 57);
  g.fillStyle = '#111111'; g.fillRect(40, 110, 1520, 734);
  g.fillStyle = '#ffffff'; g.font = `800 52px ${DISPLAY}`; g.fillText('nabz', 40, 935);
  g.font = `500 28px ${SANS}`; g.fillStyle = '#c9d5f5';
  g.fillText('25/25 names · 97/97 values · 8 of 8 urgent in the top 8', 250, 928);
  g.fillStyle = '#ef4444'; roundRect(g, 1210, 890, 350, 62, 31); g.fill();
  g.fillStyle = '#fff'; g.font = `600 26px ${SANS}`; g.fillText('Built in one day', 1252, 930);
}

// OotaPass: a browser-window frame. The real recording plays in the dark area (see main.js).
function featureOota(g) {
  frame(g, '#0b0e18');
  g.fillStyle = '#151a2a'; g.fillRect(0, 0, FW, 96);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, k) => { g.fillStyle = c; g.beginPath(); g.arc(50 + k * 34, 48, 11, 0, 7); g.fill(); });
  g.fillStyle = '#0b0e18'; roundRect(g, 200, 24, 900, 48, 24); g.fill();
  g.fillStyle = '#9fb0d0'; g.font = `500 24px ${MONO}`; g.fillText('ootapass · scripted demo · synthetic data', 232, 57);
  g.fillStyle = '#0e1220'; g.fillRect(40, 110, 1520, 734);
  g.fillStyle = '#ffffff'; g.font = `800 52px ${DISPLAY}`; g.fillText('OotaPass', 40, 935);
  g.font = `400 italic 36px ${SERIF}`; g.fillStyle = '#c9d5f5'; g.fillText('night board · runner app · plan comparison', 360, 932);
  g.fillStyle = '#ff5a1f'; roundRect(g, 1150, 890, 410, 62, 31); g.fill();
  g.fillStyle = '#fff'; g.font = `600 26px ${SANS}`; g.fillText('Shortlisted · Rewired', 1190, 930);
}

function featureLaali(g) {
  frame(g, '#120a1c');
  const gr = g.createLinearGradient(0, 0, FW, FH);
  gr.addColorStop(0, 'rgba(167,139,250,.35)'); gr.addColorStop(1, 'rgba(126,224,195,.15)');
  g.fillStyle = gr; g.fillRect(0, 0, FW, FH);
  label(g, "CODE RED '26 · BMSIT&M E-CELL · UNISYS TRACK", 80, 110, '#c4b5fd');
  g.fillStyle = '#fff'; g.font = `800 150px ${DISPLAY}`; g.fillText('Laali', 76, 290);
  g.font = `400 italic 58px ${SERIF}`; g.fillStyle = '#e9e3ff';
  g.fillText('A lullaby as an early-warning signal.', 84, 380);
  // waveform
  g.strokeStyle = '#c4b5fd'; g.lineWidth = 5;
  for (let x = 80; x < FW - 80; x += 14) {
    const h = (Math.sin(x * 0.011) * 0.5 + 0.6) * (Math.sin(x * 0.047) * 0.5 + 0.5) * 150 + 8;
    g.beginPath(); g.moveTo(x, 560 - h / 2); g.lineTo(x, 560 + h / 2); g.stroke();
  }
  const steps = ['Daily voice note', 'Rules-based safety check', 'Counselor review'];
  steps.forEach((s, k) => {
    const x = 80 + k * 490;
    g.fillStyle = 'rgba(255,255,255,.1)'; roundRect(g, x, 720, 450, 110, 22); g.fill();
    g.fillStyle = '#fff'; g.font = `600 34px ${SANS}`; g.fillText(s, x + 32, 788);
  });
  g.fillStyle = '#7ee0c3'; roundRect(g, 80, 880, 290, 64, 32); g.fill();
  g.fillStyle = '#0b1a14'; g.font = `700 28px ${SANS}`; g.fillText('IN PROGRESS', 118, 922);
}

const FEATURES = [featureRewired, featureNabz, featureOota, featureLaali];

export function makeFeature(i) {
  const c = document.createElement('canvas');
  c.width = FW; c.height = FH;
  const g = c.getContext('2d');
  FEATURES[i](g);
  return toTexture(c);
}

function toTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Brushed-metal direction map for the stage (circular brushing).
// Red/green = direction of the brush strokes, blue = strength.
export function makeCircularBrush(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 2 - 1, v = y / size * 2 - 1;
    const len = Math.hypot(u, v) || 1;
    const i = (y * size + x) * 4;
    data[i] = ((-v / len) * 0.5 + 0.5) * 255;
    data[i + 1] = ((u / len) * 0.5 + 0.5) * 255;
    data[i + 2] = 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.needsUpdate = true;
  return t;
}

// Soft round dot used for stars and dust
export function makeDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export { fitText };
