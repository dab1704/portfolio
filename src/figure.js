// The animated "me" on the stage.
// A professionally rigged Mixamo body, customised in Blender (curly hair, white shirt),
// with motion-captured idle and walk clips. On top of those clips we turn the head to
// look up at a screen, and aim the right arm to reach for it and pull it out.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export async function createFigure(uniforms) {
  const draco = new DRACOLoader().setDecoderPath('./draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  // the .glb is ~25% smaller; the .json copy is a fallback for hosts that won't serve .glb
  const gltf = await loader.loadAsync('./me.glb').catch(() => loader.loadAsync('./me.json'));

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
      m.envMapIntensity = 0.55;
      // colour the parts to look like me: brown skin, white shirt, dark trousers
      const tint = { DB2_Skin: 0x9a6a50, DB2_Pants: 0x3a4458, DB2_Shirt: 0xf2f2f2, DB2_Shoes: 0xdddddd, DB2_Hair: 0x1a1410 }[m.name];
      if (tint !== undefined) m.color.multiply(new THREE.Color(tint));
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

  // bones are named like "mixamorig12:Head"; index them by the part after the prefix
  const B = {};
  model.traverse((o) => { if (o.isBone) B[o.name.replace(/^mixamorig\d*:?/, '')] = o; });

  // motion-captured clips from Mixamo
  const mixer = new THREE.AnimationMixer(model);
  const clip = (n) => gltf.animations.find((c) => c.name === n);
  const idle = mixer.clipAction(clip('idle')); idle.play();
  const walkA = mixer.clipAction(clip('walk')); walkA.play(); walkA.setEffectiveWeight(0);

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

    // play the clips: idle blends into the walk as he starts moving
    const w = st.walk;
    idle.setEffectiveWeight(1 - w);
    walkA.setEffectiveWeight(w);
    walkA.setEffectiveTimeScale(0.8 + speed * 0.5);
    mixer.update(reduced ? 0 : dt);

    // look: the chest leans back a little, the neck and head do the rest
    B.Head.getWorldPosition(va);
    vb.copy(st.look).sub(va);
    root.getWorldQuaternion(qa).invert(); vb.applyQuaternion(qa);
    const yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(vb.x, vb.z)));
    const pitch = Math.max(-0.4, Math.min(1.1, Math.atan2(vb.y, Math.hypot(vb.x, vb.z))));
    const lw = st.lookW * (1 - w * 0.5);
    turn('Spine2', X, -pitch * 0.18 * lw); turn('Spine2', Y, yaw * 0.2 * lw);
    turn('Neck', X, -pitch * 0.3 * lw);   turn('Neck', Y, yaw * 0.3 * lw);
    turn('Head', X, -pitch * 0.45 * lw);  turn('Head', Y, yaw * 0.4 * lw);

    // right arm: reach up for the screen, then pull it in
    const reachAmt = st.reach * (1 - st.pull * 0.7);
    if (reachAmt > 0.002) aim('RightArm', 'RightForeArm', st.reachTarget, reachAmt);
    if (reachAmt > 0.002) aim('RightForeArm', 'RightHand', st.reachTarget, reachAmt * 0.8);
    if (st.pull > 0.01) turn('RightForeArm', X, -st.pull * 1.3);
  }

  return {
    root, shadow, st, update, mats,
    walkTo(x, z) { st.goal.set(x, z); },
    arrived() { return st.pos.distanceTo(st.goal) < 0.05; },
    setBlueprint(on) { mats.forEach((m) => (m.wireframe = on)); },
  };
}
