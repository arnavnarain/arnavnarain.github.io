// The pick-and-place demo: recorded MuJoCo rollouts of two trained policies, replayed on the SO-101 model.
// Nothing is simulated here. static/home/rollouts.bin holds joint angles and cube poses at 15 Hz
// (format: int16; 6 joints in 1e-4 rad, cube xyz in 2e-5 m, cube quaternion wxyz / 32767).
import {
  BoxGeometry, BufferGeometry, CircleGeometry, DoubleSide, LatheGeometry, LineBasicMaterial, LineLoop, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Plane, Quaternion, Raycaster, RingGeometry, Shape,
  ShapeGeometry, Vector2, Vector3,
} from './vendor/three.module.js';
import { armScene, get } from './so101.js';

const HZ = 15, HOLD = 1.3, W = 13;
const COLORS = { cube: '#c9e265', bowl: '#efeaf4', line: '#efeaf4' };

export async function armDemo(hero) {
  const $ = (s) => hero.querySelector(s), stage = $('.stage');
  const [{ info, renderer, scene, world, joints }, rolls] = await Promise.all([
    armScene(stage, hero.dataset.src), get(`${hero.dataset.src}rollouts.bin`, 'arrayBuffer')]);
  const frames = new Int16Array(rolls);
  const eps = info.episodes;

  // ---- cube and bowl
  const cube = new Mesh(new BoxGeometry(info.cube, info.cube, info.cube), new MeshStandardMaterial({ color: COLORS.cube, roughness: 0.6 }));
  cube.castShadow = cube.receiveShadow = true;
  const [r, h, t] = info.bowl;
  const bowl = new Mesh(
    new LatheGeometry([[0, 0.004], [r, 0.004], [r, h], [r + t, h], [r + t, 0], [0, 0]].map((p) => new Vector2(...p)), 64),
    new MeshStandardMaterial({ color: COLORS.bowl, roughness: 0.5, side: DoubleSide }));
  bowl.rotation.x = Math.PI / 2;
  bowl.castShadow = bowl.receiveShadow = true;
  world.add(cube, bowl);

  // ---- the demo area and one mark per test cube
  const area = new LineLoop(
    new BufferGeometry().setFromPoints(info.area.map(([x, y]) => new Vector3(x, y, 0.0006))),
    new LineBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.95 }));
  world.add(area);
  const patch = new Mesh(new ShapeGeometry(new Shape(info.area.map((p) => new Vector2(...p)))),
    new MeshBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.14 }));
  patch.position.z = 0.0002;
  world.add(patch);
  const dot = new CircleGeometry(0.0036, 20), ring = new RingGeometry(0.0026, 0.0036, 24);
  const yes = new MeshBasicMaterial({ color: COLORS.cube });
  const no = new MeshBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.55 });
  const marks = eps.map((e) => {
    const m = new Mesh(dot, yes);
    m.position.set(e.cube[0], e.cube[1], 0.0004);
    world.add(m);
    return m;
  });
  const halo = new Mesh(new RingGeometry(0.0062, 0.0074, 32), new MeshBasicMaterial({ color: COLORS.line }));
  halo.visible = false;
  world.add(halo);

  // ---- state
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const s = { ep: 0, arm: 1, t: 0, playing: !still, touring: true, visible: true };
  const q0 = new Quaternion(), q1 = new Quaternion();

  function pose(time) {
    const e = eps[s.ep], [at, n] = e.runs[s.arm];
    const f = Math.min(time * HZ, n - 1), i = Math.floor(f), k = f - i;
    const a = (at + i) * W, b = (at + Math.min(i + 1, n - 1)) * W;
    const v = (j) => frames[a + j] + (frames[b + j] - frames[a + j]) * k;
    joints.forEach((g, j) => { g.rotation.z = v(j) * 1e-4; });
    cube.position.set(v(6) * 2e-5, v(7) * 2e-5, v(8) * 2e-5);
    q0.set(frames[a + 10], frames[a + 11], frames[a + 12], frames[a + 9]).normalize();
    q1.set(frames[b + 10], frames[b + 11], frames[b + 12], frames[b + 9]).normalize();
    cube.quaternion.slerpQuaternions(q0, q1, k);
  }
  const length = () => (eps[s.ep].runs[s.arm][1] - 1) / HZ;

  const buttons = [...hero.querySelectorAll('[data-arm]')], status = $('.status'), play = $('.play');
  function show() {
    const e = eps[s.ep], ok = e.runs[s.arm][2], done = s.t >= length();
    bowl.position.set(e.bowl[0], e.bowl[1], 0);
    marks.forEach((m, i) => {
      const good = eps[i].runs[s.arm][2];
      m.geometry = good ? dot : ring;
      m.material = good ? yes : no;
    });
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.arm === s.arm)));
    hero.dataset.showing = s.arm;
    const where = e.out > 0 ? `Cube ${e.out.toFixed(1)} cm outside the demo area` : 'Cube inside the demo area';
    status.textContent = done ? `${where}: ${ok ? 'in the bowl.' : 'missed.'}` : `${where}.`;
    status.classList.toggle('ok', done && !!ok);
    play.textContent = s.playing ? 'Pause' : 'Play';
  }
  function go(ep, arm, byHand) {
    Object.assign(s, { ep, arm, t: 0 });
    if (byHand) { s.touring = false; s.playing = true; }
    show(); pose(0); wake();
  }
  // Left alone, it shows each test cube with the practised policy, then the original one, in the order they were tested.
  const next = () => (s.touring && s.arm === 1 ? go(s.ep, 0) : go((s.ep + 1) % eps.length, s.touring ? 1 : s.arm));

  buttons.forEach((b) => b.addEventListener('click', () => go(s.ep, +b.dataset.arm, true)));
  $('.next').addEventListener('click', () => go((s.ep + 1) % eps.length, s.arm, true));
  play.addEventListener('click', () => { s.playing = !s.playing; if (s.t >= length()) s.t = 0; show(); wake(); });

  // ---- camera: framed per screen shape, drag sideways to look around
  const camera = new PerspectiveCamera(26, 1, 0.05, 10);
  const look = new Vector3(0.125, 0.075, 0), turn = { now: 0, to: 0 };
  function frame() {
    const w = stage.clientWidth, hgt = stage.clientHeight;
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    frame.dist = Math.max(0.96, 1.08 / camera.aspect);
    camera.updateProjectionMatrix();
    draw();          // resizing clears the canvas
    wake();
  }
  function aim() {
    const az = 0.50 + turn.now, el = 0.56, d = frame.dist;
    camera.position.set(look.x + d * Math.cos(el) * Math.cos(az), look.y + d * Math.sin(el), look.z + d * Math.cos(el) * Math.sin(az));
    camera.lookAt(look);
  }

  function draw() {
    aim();
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }

  const ray = new Raycaster(), ground = new Plane(new Vector3(0, 1, 0), 0), hit = new Vector3();
  function nearest(ev) {
    const box = stage.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((ev.clientX - box.left) / box.width) * 2 - 1, 1 - ((ev.clientY - box.top) / box.height) * 2), camera);
    if (!ray.ray.intersectPlane(ground, hit)) return -1;
    const x = hit.x, y = -hit.z;
    let best = -1, far = 0.03;
    eps.forEach((e, i) => { const d = Math.hypot(e.cube[0] - x, e.cube[1] - y); if (d < far) { far = d; best = i; } });
    return best;
  }
  let drag = null;
  stage.addEventListener('pointerdown', (ev) => { drag = { x: ev.clientX, from: turn.to, moved: false }; });
  addEventListener('pointerup', () => { setTimeout(() => { drag = null; }); });
  addEventListener('pointercancel', () => { drag = null; });
  stage.addEventListener('pointermove', (ev) => {
    if (drag) {
      const dx = ev.clientX - drag.x;
      if (Math.abs(dx) > 6) drag.moved = true;
      if (drag.moved) turn.to = Math.max(-0.9, Math.min(0.75, drag.from + dx * 0.005));
    } else if (ev.pointerType === 'mouse') {
      const i = nearest(ev);
      halo.visible = i >= 0;
      if (i >= 0) halo.position.set(eps[i].cube[0], eps[i].cube[1], 0.0005);
      stage.style.cursor = i >= 0 ? 'pointer' : 'grab';
    }
    wake();
  });
  stage.addEventListener('pointerleave', () => { halo.visible = false; wake(); });
  stage.addEventListener('click', (ev) => {
    if (drag?.moved) return;
    const i = nearest(ev);
    if (i >= 0) go(i, s.arm, true);
  });

  // ---- draw only while something moves and the hero is on screen
  let raf = 0, last = 0, wasDone = false;
  function wake() { if (!raf && s.visible) { last = 0; raf = requestAnimationFrame(tick); } }
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (s.playing) {
      s.t += dt;
      const done = s.t >= length();
      if (done !== wasDone) { wasDone = done; show(); }
      if (s.t > length() + HOLD) next();
      pose(s.t);
    }
    turn.now += (turn.to - turn.now) * (1 - Math.exp(-dt * 12));
    const turning = Math.abs(turn.to - turn.now) > 1e-3;
    draw();
    if (s.visible && !raf && (s.playing || turning)) raf = requestAnimationFrame(tick);
  }
  new ResizeObserver(frame).observe(stage);
  new IntersectionObserver(([e]) => { s.visible = e.isIntersecting; wake(); }).observe(stage);

  frame();
  if (still) { show(); s.t = 2.5; pose(s.t); wake(); } else go(0, 1);
  hero.classList.add('ready');
}
