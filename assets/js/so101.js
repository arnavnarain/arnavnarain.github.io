// The SO-101 arm on a lit, shadow-catching floor. Shared by the cup hero and the put-down demo.
import {
  AmbientLight, BufferAttribute, BufferGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PlaneGeometry, Scene, ShadowMaterial, WebGLRenderer,
} from './vendor/three.module.js';

export async function get(url, kind) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r[kind]();
}

export async function armScene(stage, base) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  const [info, meshes] = await Promise.all([get(`${base}scene.json`, 'json'), get(`${base}arm.bin`, 'arrayBuffer')]);

  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  stage.append(renderer.domElement);

  const scene = new Scene();
  const world = new Group();          // MuJoCo is z-up, three.js is y-up
  world.rotation.x = -Math.PI / 2;
  scene.add(world);
  scene.add(new HemisphereLight('#fff4e8', '#6a5590', 1.9), new AmbientLight('#ffffff', 0.25));
  const sun = new DirectionalLight('#fff1e0', 3.1);
  sun.position.set(0.62, 0.95, -0.3);
  sun.target.position.set(0.14, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -0.5, right: 0.5, top: 0.5, bottom: -0.5, near: 0.1, far: 2 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.002;
  sun.shadow.radius = 4;
  const rim = new DirectionalLight('#b9a5ff', 1.1);
  rim.position.set(-0.6, 0.5, 0.5);
  scene.add(sun, sun.target, rim);

  const floor = new Mesh(new PlaneGeometry(4, 4), new ShadowMaterial({ color: '#08050f', opacity: 0.5 }));
  floor.receiveShadow = true;
  world.add(floor);

  // ---- the arm
  const plastic = new MeshStandardMaterial({ color: '#ff7a14', roughness: 0.55 });
  const servo = new MeshStandardMaterial({ color: '#17141d', roughness: 0.42, metalness: 0.1 });
  const joints = [], bodies = [];
  for (const b of info.bodies) {
    const frame = new Group(), hinge = new Group();
    frame.position.fromArray(b.pos);
    frame.quaternion.set(b.quat[1], b.quat[2], b.quat[3], b.quat[0]);
    frame.add(hinge);
    (b.parent < 0 ? world : bodies[b.parent]).add(frame);
    bodies.push(hinge);
    if (b.parent >= 0) joints.push(hinge);
  }
  for (const p of info.parts) {
    const mesh = new Mesh(creased(meshes, p), p.dark ? servo : plastic);
    mesh.castShadow = mesh.receiveShadow = true;
    bodies[p.body].add(mesh);
  }

  return { info, renderer, scene, world, joints };
}

// Quantized, indexed mesh -> triangles with smooth curves and sharp edges (35 degree crease).
function creased(buffer, p) {
  const pos = new Uint16Array(buffer, p.at, p.nv * 3), idx = new Uint16Array(buffer, p.at + p.nv * 6, p.nf * 3);
  const at = (i, k) => p.lo[k] + pos[i * 3 + k] * p.sc[k];
  const out = new Float32Array(p.nf * 9), face = new Float32Array(p.nf * 3), nrm = new Float32Array(p.nf * 9);
  const touching = Array.from({ length: p.nv }, () => []);
  for (let f = 0; f < p.nf; f++) {
    for (let c = 0; c < 3; c++) {
      const i = idx[f * 3 + c];
      touching[i].push(f);
      for (let k = 0; k < 3; k++) out[f * 9 + c * 3 + k] = at(i, k);
    }
    const o = f * 9, ux = out[o + 3] - out[o], uy = out[o + 4] - out[o + 1], uz = out[o + 5] - out[o + 2];
    const vx = out[o + 6] - out[o], vy = out[o + 7] - out[o + 1], vz = out[o + 8] - out[o + 2];
    face[f * 3] = uy * vz - uz * vy; face[f * 3 + 1] = uz * vx - ux * vz; face[f * 3 + 2] = ux * vy - uy * vx;
  }
  const len = (f) => Math.hypot(face[f * 3], face[f * 3 + 1], face[f * 3 + 2]) || 1e-20, cos = Math.cos(0.61);
  for (let f = 0; f < p.nf; f++) {
    for (let c = 0; c < 3; c++) {
      let x = 0, y = 0, z = 0;
      for (const g of touching[idx[f * 3 + c]]) {
        const d = face[f * 3] * face[g * 3] + face[f * 3 + 1] * face[g * 3 + 1] + face[f * 3 + 2] * face[g * 3 + 2];
        if (d >= cos * len(f) * len(g)) { x += face[g * 3]; y += face[g * 3 + 1]; z += face[g * 3 + 2]; }
      }
      const l = Math.hypot(x, y, z) || 1;
      nrm.set([x / l, y / l, z / l], f * 9 + c * 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(out, 3));
  g.setAttribute('normal', new BufferAttribute(nrm, 3));
  return g;
}
