// The home page hero: an SO-101 picking up a crushable cup, recorded in MuJoCo and replayed here.
// A scripted controller is driving, not a trained policy. static/home/cup.bin holds 30 frames a second of int16:
// 6 joints (1e-4 rad), cup xyz (2e-5 m), cup quaternion wxyz (/32767), the cup's 16 wall springs (1e-6 m), squeeze (1e-3 N).
import {
  BoxGeometry, BufferAttribute, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera,
  Quaternion, Vector2, Vector3,
} from './vendor/three.module.js';
import { armScene, get } from './so101.js';

const PADS = 16, SIDES = 64, WALL = 0.0012;

export async function cupHero(hero) {
  const $ = (s) => hero.querySelector(s), stage = $('.stage'), base = hero.dataset.src;
  const [{ renderer, scene, world, joints }, cups, bin] = await Promise.all([
    armScene(stage, base), get(`${base}cup.json`, 'json'), get(`${base}cup.bin`, 'arrayBuffer')]);
  const frames = new Int16Array(bin), { hz, width: W, runs } = cups;

  // ---- the tray
  const plastic = new MeshStandardMaterial({ color: '#64567f', roughness: 0.6 });
  const tray = new Group(), { inner, wall, thick } = cups.tray, side = inner / 2 + thick / 2, long = inner + thick * 2;
  for (const [x, y, z, at] of [[long, long, 0.004, [0, 0, 0.002]], [thick, long, wall, [side, 0, wall / 2]], [thick, long, wall, [-side, 0, wall / 2]],
    [long, thick, wall, [0, side, wall / 2]], [long, thick, wall, [0, -side, wall / 2]]]) {
    const m = new Mesh(new BoxGeometry(x, y, z), plastic);
    m.position.fromArray(at);
    m.castShadow = m.receiveShadow = true;
    tray.add(m);
  }
  world.add(tray);

  // ---- the cup: one smooth wall drawn through the simulation's 16 spring-loaded pads
  const cup = new Mesh(undefined, new MeshStandardMaterial({ color: '#c9e265', roughness: 0.55, side: DoubleSide }));
  cup.castShadow = cup.receiveShadow = true;
  world.add(cup);
  let rest = null;
  function newCup({ r, h }) {
    const b = -h / 2, t = h / 2, in_ = r - WALL;
    const profile = [[0, b], [r, b], [r, t], [in_, t], [in_, b + 0.002], [0, b + 0.002]].map((p) => new Vector2(...p));
    cup.geometry.dispose();
    cup.geometry = new LatheGeometry(profile, SIDES).rotateX(Math.PI / 2);
    rest = cup.geometry.attributes.position.array.slice();
    cup.geometry.attributes.position = new BufferAttribute(rest.slice(), 3);
  }
  const press = new Float32Array(PADS);
  function dent() {
    const pos = cup.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1], r = Math.hypot(x, y);
      if (r < 1e-6) continue;
      const f = ((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * PADS, a = Math.floor(f) % PADS, k = f - Math.floor(f);
      const s = k * k * (3 - 2 * k), d = press[a] + (press[(a + 1) % PADS] - press[a]) * s;
      pos.array[i * 3] = x * (1 + d / r);
      pos.array[i * 3 + 1] = y * (1 + d / r);
    }
    pos.needsUpdate = true;
  }

  // ---- playback
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const s = { run: 0, t: 0, playing: !still, visible: true };
  const q0 = new Quaternion(), q1 = new Quaternion(), play = $('.play'), grip = $('.grip'), limit = $('.limit');
  const length = () => (runs[s.run].n - 1) / hz;
  function pose() {
    const { at, n } = runs[s.run], f = Math.min(s.t * hz, n - 1), i = Math.floor(f), k = f - i;
    const a = (at + i) * W, b = (at + Math.min(i + 1, n - 1)) * W;
    const v = (j) => frames[a + j] + (frames[b + j] - frames[a + j]) * k;
    joints.forEach((g, j) => { g.rotation.z = v(j) * 1e-4; });
    cup.position.set(v(6) * 2e-5, v(7) * 2e-5, v(8) * 2e-5);
    q0.set(frames[a + 10], frames[a + 11], frames[a + 12], frames[a + 9]).normalize();
    q1.set(frames[b + 10], frames[b + 11], frames[b + 12], frames[b + 9]).normalize();
    cup.quaternion.slerpQuaternions(q0, q1, k);
    for (let p = 0; p < PADS; p++) press[p] = v(13 + p) * 1e-6;
    dent();
    grip.textContent = (v(29) * 1e-3).toFixed(1);
  }
  function go(run) {
    s.run = run; s.t = 0;
    tray.position.set(...runs[run].tray, 0);
    limit.textContent = runs[run].crush.toFixed(1);
    newCup(runs[run]); pose(); show(); wake();
  }
  function show() { play.textContent = s.playing ? 'Pause' : 'Play'; }
  play.addEventListener('click', () => { s.playing = !s.playing; show(); wake(); });
  $('.next').addEventListener('click', () => { s.playing = true; go((s.run + 1) % runs.length); });

  // ---- camera: framed per screen shape, drag sideways to look around
  const camera = new PerspectiveCamera(26, 1, 0.05, 10), look = new Vector3(0.115, 0.085, 0), turn = { now: 0, to: 0 };
  let dist = 1.2;
  function frame() {
    const w = stage.clientWidth, h = stage.clientHeight, wide = w > 860;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (wide) camera.setViewOffset(w, h, -w * 0.19, 0, w, h); else camera.clearViewOffset();
    dist = wide ? Math.max(1.06, 1.62 / camera.aspect) : Math.max(0.94, 1.12 / camera.aspect);
    camera.updateProjectionMatrix();
    draw(); wake();          // resizing clears the canvas
  }
  function draw() {
    const az = 0.42 + turn.now, el = 0.44;
    camera.position.set(look.x + dist * Math.cos(el) * Math.cos(az), look.y + dist * Math.sin(el), look.z + dist * Math.cos(el) * Math.sin(az));
    camera.lookAt(look);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
  }
  let drag = null;
  stage.addEventListener('pointerdown', (ev) => { drag = { x: ev.clientX, from: turn.to }; });
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { drag = null; });
  stage.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    turn.to = Math.max(-0.9, Math.min(0.75, drag.from + (ev.clientX - drag.x) * 0.005));
    wake();
  });

  let raf = 0, last = 0;
  function wake() { if (!raf && s.visible) { last = 0; raf = requestAnimationFrame(tick); } }
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (s.playing) {
      s.t += dt;
      if (s.t > length()) go((s.run + 1) % runs.length); else pose();
    }
    turn.now += (turn.to - turn.now) * (1 - Math.exp(-dt * 12));
    draw();
    if (s.visible && !raf && (s.playing || Math.abs(turn.to - turn.now) > 1e-3)) raf = requestAnimationFrame(tick);
  }
  go(0);
  if (still) { s.t = 7; pose(); }        // a still of the cup in the air
  new ResizeObserver(frame).observe(stage);
  new IntersectionObserver(([e]) => { s.visible = e.isIntersecting; wake(); }).observe(stage);
  frame();
  hero.classList.add('ready');
}
