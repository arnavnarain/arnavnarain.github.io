// The engine-swap demo: sixteen paddles, each run live by a trained policy on the physics in paddle-sim.js.
import {
  AmbientLight, BoxGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, ShadowMaterial, SphereGeometry, Vector2, Vector3,
  WebGLRenderer,
} from './vendor/three.module.js';
import { BOUNCY, DEAD, DECIMATION, DT, HALF, Paddle, Policy, RADIUS, TOP } from './paddle-sim.js';

const STEP = DT * DECIMATION, GAP = 0.29, FLOOR = -0.3, RESET_AFTER = 0.9;   // s, m, m, s
const COLORS = ['#c9e265', '#ff7a14'];                                     // trained on PhysX, trained on MuJoCo-Warp

export async function paddleDemo(hero) {
  const $ = (s) => hero.querySelector(s);
  const stage = $('.stage');
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  const res = await fetch(`${hero.dataset.src}paddle-policies.bin`);
  if (!res.ok) throw new Error(`policies: ${res.status}`);
  const weights = new Float32Array(await res.arrayBuffer()), half = weights.length / 2;
  const policies = [new Policy(weights.subarray(0, half)), new Policy(weights.subarray(half))];

  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  stage.append(renderer.domElement);

  const scene = new Scene(), world = new Group();       // the simulation is z-up, three.js is y-up
  world.rotation.x = -Math.PI / 2;
  const sun = new DirectionalLight('#fff1e0', 2.9);
  sun.position.set(0.9, 2.2, 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.1, far: 5 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.004;
  scene.add(world, sun, new HemisphereLight('#fff4e8', '#6a5590', 1.7), new AmbientLight('#ffffff', 0.25));

  const floor = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ color: '#08050f', opacity: 0.45 }));
  floor.position.z = FLOOR;
  floor.receiveShadow = true;
  world.add(floor);

  const plate = new BoxGeometry(HALF * 2, HALF * 2, TOP * 2), sphere = new SphereGeometry(RADIUS, 32, 20);
  const post = new CylinderGeometry(0.006, 0.006, 1, 12).rotateX(Math.PI / 2), foot = new CylinderGeometry(0.035, 0.035, 0.008, 28).rotateX(Math.PI / 2);
  const dark = new MeshStandardMaterial({ color: '#17141d', roughness: 0.45 });
  const white = new MeshStandardMaterial({ color: '#f7f2e8', roughness: 0.5 });
  const tints = COLORS.map((color) => new MeshStandardMaterial({ color, roughness: 0.6 }));
  const add = (parent, geometry, material) => {
    const m = new Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // Two blocks of eight: PhysX-trained on the left, MuJoCo-Warp-trained on the right.
  const rigs = [];
  for (let k = 0; k < 2; k++) {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 2; col++) {
        const at = new Group();
        at.position.set((k ? 1 : -1) * (0.19 + (k ? col : 1 - col) * GAP), (1.5 - row) * GAP, 0);
        world.add(at);
        const base = add(at, foot, dark), rod = add(at, post, dark), tilt = new Group(), ball = add(at, sphere, white);
        base.position.z = FLOOR + 0.004;
        at.add(tilt);
        const face = add(tilt, plate, tints[k]);
        const sim = new Paddle(policies[k]);
        const rig = { k, sim, rod, tilt, ball, face, downFor: 0, was: null, now: null };
        face.userData.rig = ball.userData.rig = rig;
        for (let i = 0; i < 40 + rigs.length * 7; i++) sim.step(DEAD);      // start mid-rally, out of step with each other
        rig.was = rig.now = snapshot(sim);
        rigs.push(rig);
      }
    }
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const s = { contact: DEAD, playing: !still, touring: !still, since: 0, owed: 0, visible: true, dropped: [0, 0] };
  const buttons = [...hero.querySelectorAll('[data-contact]')], counts = [...hero.querySelectorAll('.tally output')], play = $('.play');
  function show() {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.contact === s.contact)));
    counts.forEach((c, k) => { c.textContent = s.dropped[k]; });
    play.textContent = s.playing ? 'Pause' : 'Play';
  }
  function swap(contact, byHand) {
    s.contact = contact;
    s.since = 0;
    s.dropped = [0, 0];
    if (byHand) { s.touring = false; s.playing = true; }
    for (const r of rigs) r.sim.was = null;
    show(); wake();
  }
  buttons.forEach((b) => b.addEventListener('click', () => swap(+b.dataset.contact, true)));
  play.addEventListener('click', () => { s.playing = !s.playing; show(); wake(); });

  function advance() {
    for (const r of rigs) {
      const wasLost = r.sim.lost;
      r.was = r.now;
      r.sim.step(s.contact);
      if (r.sim.lost && !wasLost) { s.dropped[r.k]++; r.downFor = 0; show(); }
      if (r.sim.lost) {
        r.downFor += STEP;
        if (r.downFor > RESET_AFTER) { r.sim.reset(); r.was = snapshot(r.sim); }
      }
      r.now = snapshot(r.sim);
    }
    s.since += STEP;
    // Left alone, it swaps engines by itself: a calm start, then the collapse.
    if (s.touring && s.since > (s.contact === DEAD ? 5 : 11)) swap(s.contact === DEAD ? BOUNCY : DEAD);
  }
  function place(k) {
    const mix = (a, b) => a + (b - a) * k;
    for (const { was, now, tilt, ball, rod, sim } of rigs) {
      const z = mix(was[0], now[0]);
      tilt.position.z = z;
      tilt.rotation.set(mix(was[1], now[1]), mix(was[2], now[2]), 0);
      rod.scale.z = z - FLOOR;
      rod.position.z = (z + FLOOR) / 2;
      ball.position.set(mix(was[3], now[3]), mix(was[4], now[4]), mix(was[5], now[5]));
      ball.visible = !sim.lost || ball.position.z > FLOOR - 0.02;
    }
  }

  const camera = new PerspectiveCamera(24, 1, 0.1, 20), look = new Vector3();
  const turn = { now: 0, to: 0 };
  let dist = 4;
  function frame() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    dist = Math.max(3.7, 4.2 / camera.aspect);
    camera.updateProjectionMatrix();
    draw(); wake();
  }
  function draw() {
    const az = 0.92 + turn.now, el = 0.52;
    look.set(0, -0.06, 0);
    camera.position.set(dist * Math.cos(el) * Math.cos(az), look.y + dist * Math.sin(el), dist * Math.cos(el) * Math.sin(az));
    camera.lookAt(look);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  const ray = new Raycaster(), targets = rigs.flatMap((r) => [r.face, r.ball]);
  const pick = (ev) => {
    const b = stage.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((ev.clientX - b.left) / b.width) * 2 - 1, 1 - ((ev.clientY - b.top) / b.height) * 2), camera);
    return ray.intersectObjects(targets)[0]?.object.userData.rig;
  };
  let drag = null;
  stage.addEventListener('pointerdown', (ev) => { drag = { x: ev.clientX, from: turn.to, moved: false }; });
  addEventListener('pointerup', () => setTimeout(() => { drag = null; }));
  addEventListener('pointercancel', () => { drag = null; });
  stage.addEventListener('pointermove', (ev) => {
    if (drag) {
      const dx = ev.clientX - drag.x;
      if (Math.abs(dx) > 6) drag.moved = true;
      if (drag.moved) turn.to = Math.max(-0.7, Math.min(0.9, drag.from + dx * 0.004));
      wake();
    } else if (ev.pointerType === 'mouse') stage.style.cursor = pick(ev) ? 'pointer' : 'grab';
  });
  stage.addEventListener('click', (ev) => {
    if (drag?.moved) return;
    const r = pick(ev);
    if (!r || r.sim.lost) return;
    const a = Math.random() * 2 * Math.PI;
    r.sim.v[0] += 0.18 * Math.cos(a);
    r.sim.v[1] += 0.18 * Math.sin(a);
    s.playing = true; show(); wake();
  });

  let raf = 0, last = 0;
  function wake() { if (!raf && s.visible) { last = 0; raf = requestAnimationFrame(tick); } }
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (s.playing) {
      for (s.owed += dt; s.owed >= STEP; s.owed -= STEP) advance();
      place(s.owed / STEP);
    }
    turn.now += (turn.to - turn.now) * (1 - Math.exp(-dt * 12));
    draw();
    if (s.visible && !raf && (s.playing || Math.abs(turn.to - turn.now) > 1e-3)) raf = requestAnimationFrame(tick);
  }
  new ResizeObserver(frame).observe(stage);
  new IntersectionObserver(([e]) => { s.visible = e.isIntersecting; wake(); }).observe(stage);

  place(1); show(); frame();
  hero.classList.add('ready');
}

const snapshot = ({ q, p }) => [q[0], q[1], q[2], p[0], p[1], p[2]];
