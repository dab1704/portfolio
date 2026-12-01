// The animated "me" on the stage.
// The model (me.glb) was built and rigged in Blender: curly hair, navy shirt with
// rolled sleeves, jeans, a 19-bone skeleton. Here we move those bones in code
// so it can walk, look up at a screen, reach for it and pull it out.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export async function createFigure(uniforms) {
  const draco = new DRACOLoader().setDecoderPath('./draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await loader.loadAsync('./me.json');

  const root = new THREE.Group();
  const model = gltf.scene;
  root.add(model);

  // materials: keep Blender's colours, add a cool blue rim so the figure reads against the room
  const mats = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false; // skinned meshes move outside their original bounds
    const list = Array.isArray(o.material) ? o.material : [o.material];
    list.forEach((m) => {
      m.envMapIntensity = 0.7;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uRimPower = uniforms.uPower;
        sh.uniforms.uBlueprint = uniforms.uBlueprint;
        sh.fragmentShader = 'uniform float uRimPower; uniform float uBlueprint;\n' + sh.fragmentShader.replace(
          '#include <dithering_fragment>',
          `float rimF = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
           gl_FragColor.rgb += vec3(0.25, 0.42, 1.1) * rimF * (0.25 + 0.75 * uRimPower) * ${/hair|eye/i.test(m.name) ? '0.15' : '1.0'};
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.35, 0.65, 1.0) * (0.2 + rimF), uBlueprint);
           #include <dithering_fragment>`);
      };
      mats.push(m);
    });
  });

  // three.js strips dots from names ("hand.R" -> "handR"), so index bones both ways
  const B = {};
  model.traverse((o) => { if (o.isBone) B[o.name] = o; });
  for (const n of ['L', 'R']) for (const part of ['shoulder', 'upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot']) {
    const bone = B[part + '.' + n] || B[part + n];
    if (bone) B[part + '.' + n] = bone;
  }
  const rest = {};
  for (const n in B) rest[n] = B[n].quaternion.clone();
  const hipsRestY = B.hips.position.y;

  // soft contact shadow under the feet
  const shadowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;

  // ---------- state ----------
  const st = {
    pos: new THREE.Vector2(0, 0.2), goal: new THREE.Vector2(0, 0.2),
    heading: Math.PI, phase: 0, walk: 0,
    look: new THREE.Vector3(0, 20, -2), lookW: 0.7, lookWGoal: 0.7,
    reach: 0, reachGoal: 0, pull: 0, pullGoal: 0,
    reachTarget: new THREE.Vector3(0, 3, -7), faceTarget: null,
  };

  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
  const va = new THREE.Vector3(), vb = new THREE.Vector3();
  const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  const angDamp = (a, b, k, dt) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * (1 - Math.exp(-k * dt)); };

  // rotate a bone by `angle` around an axis given in the figure's own space (x = right, y = up, z = forward)
  function turn(name, axis, angle) {
    const b = B[name]; if (!b || !angle) return;
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(qa);
    root.getWorldQuaternion(qb);
    qc.copy(qa).invert().multiply(qb);            // figure space -> parent space
    va.copy(axis).applyQuaternion(qc).normalize();
    qa.setFromAxisAngle(va, angle);
    b.quaternion.premultiply(qa);
  }

  // point a bone (towards its child) at a world target, mixed by `amount`
  function aim(name, childName, target, amount) {
    const b = B[name], c = B[childName]; if (!b || !c || amount <= 0) return;
    b.updateWorldMatrix(true, false);
    const from = b.getWorldPosition(new THREE.Vector3());
    const cur = c.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
    const want = vb.copy(target).sub(from).normalize();
    qa.setFromUnitVectors(cur, want);               // world-space correction
    b.parent.getWorldQuaternion(qb);
    const world = b.getWorldQuaternion(new THREE.Quaternion());
    const aimedWorld = qa.multiply(world);
    const aimedLocal = qb.invert().multiply(aimedWorld);
    b.quaternion.slerp(aimedLocal, amount);
  }

  function update(dt, time, reduced) {
    // walk toward the goal spot
    const dx = st.goal.x - st.pos.x, dz = st.goal.y - st.pos.y;
    const dist = Math.hypot(dx, dz);
    let speed = 0;
    if (dist > 0.03) {
      if (reduced) st.pos.copy(st.goal);
      else {
        speed = Math.min(1.3, dist * 3);
        const step = Math.min(dist, speed * dt);
        st.pos.x += (dx / dist) * step; st.pos.y += (dz / dist) * step;
        st.heading = angDamp(st.heading, Math.atan2(dx, dz), 8, dt);
      }
    } else if (st.faceTarget) {
      st.heading = angDamp(st.heading, Math.atan2(st.faceTarget.x - st.pos.x, st.faceTarget.z - st.pos.y), 4, dt);
    }
    st.walk = damp(st.walk, speed > 0.05 ? Math.min(1, speed / 1.1) : 0, 6, dt);
    st.phase += dt * (2.0 + speed * 4.4);
    st.lookW = damp(st.lookW, st.lookWGoal, 3, dt);
    st.reach = damp(st.reach, st.reachGoal, 5, dt);
    st.pull = damp(st.pull, st.pullGoal, 7, dt);

    root.position.set(st.pos.x, root.position.y, st.pos.y);
    root.rotation.y = st.heading;
    shadow.position.set(st.pos.x, root.position.y + 0.004, st.pos.y);
    root.updateWorldMatrix(true, false);

    // start every frame from the rest pose
    for (const n in B) B[n].quaternion.copy(rest[n]);
    const w = st.walk, p = st.phase;
    const breathe = Math.sin(time * 1.6) * (1 - w);

    // hips + legs: walk cycle blended with a calm idle
    B.hips.position.y = hipsRestY - Math.abs(Math.sin(p)) * 0.03 * w + breathe * 0.003;
    turn('hips', Y, Math.sin(p) * 0.12 * w);
    turn('hips', Z, Math.sin(time * 0.7) * 0.02 * (1 - w));
    turn('thigh.L', X, -Math.sin(p) * 0.5 * w);
    turn('thigh.R', X, Math.sin(p) * 0.5 * w);
    turn('shin.L', X, Math.max(0, Math.sin(p - 1.4)) * 0.9 * w + 0.03);
    turn('shin.R', X, Math.max(0, Math.sin(p + Math.PI - 1.4)) * 0.9 * w + 0.03);
    turn('foot.L', X, -Math.max(0, Math.sin(p - 1.4)) * 0.3 * w);
    turn('foot.R', X, -Math.max(0, Math.sin(p + Math.PI - 1.4)) * 0.3 * w);

    // look: the chest leans back a little, the neck and head do the rest
    B.head.getWorldPosition(va);
    vb.copy(st.look).sub(va);
    root.getWorldQuaternion(qa).invert(); vb.applyQuaternion(qa);
    const yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(vb.x, vb.z)));
    const pitch = Math.max(-0.4, Math.min(1.15, Math.atan2(vb.y, Math.hypot(vb.x, vb.z))));
    const lw = st.lookW;
    turn('spine', Y, yaw * 0.15 * lw - Math.sin(p) * 0.1 * w);
    turn('chest', Y, yaw * 0.2 * lw);
    turn('chest', X, -pitch * 0.22 * lw + breathe * 0.01);
    turn('neck', Y, yaw * 0.25 * lw); turn('neck', X, -pitch * 0.28 * lw);
    turn('head', Y, yaw * 0.35 * lw); turn('head', X, -pitch * 0.45 * lw);

    // arms hang relaxed and swing when walking
    turn('upper_arm.L', Z, -0.1); turn('upper_arm.R', Z, 0.1);
    turn('upper_arm.L', X, Math.sin(p) * 0.4 * w);
    turn('upper_arm.R', X, -Math.sin(p) * 0.4 * w);
    turn('forearm.L', X, -(0.15 + 0.25 * w));
    // right arm: reach up for the screen, then pull it in
    const reachAmt = st.reach * (1 - st.pull * 0.7);
    if (reachAmt > 0.002) aim('upper_arm.R', 'forearm.R', st.reachTarget, reachAmt);
    turn('forearm.R', X, -(0.15 + 0.25 * w + st.pull * 1.4));
    if (st.pull > 0.01) turn('forearm.L', X, -st.pull * 0.2);
  }

  return {
    root, shadow, st, update, mats,
    walkTo(x, z) { st.goal.set(x, z); },
    arrived() { return st.pos.distanceTo(st.goal) < 0.05; },
    setBlueprint(on) { mats.forEach((m) => (m.wireframe = on)); },
  };
}
