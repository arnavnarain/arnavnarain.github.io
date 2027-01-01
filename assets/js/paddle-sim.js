// A small rigid-body simulation of the paddle rig from the sim2sim project, plus the trained policies that drive it.
// Masses, gains, limits, timing and reset ranges are the ones in paddle-bounce/paddle_bounce/spec.py and env_cfg.py.
//
// The paddle hangs on three joints (z slide, then roll about x, then pitch about y), each with a PD position servo.
// The ball is a sphere that hits the paddle's top face, with Coulomb friction and one of two contact models (below).
// The ball weighs 2.7 g against the paddle's 170 g, so its push back on the paddle is ignored.

export const DT = 0.005, DECIMATION = 4;                       // 200 Hz physics, 50 Hz policy
export const HALF = 0.10, TOP = 0.005, RADIUS = 0.020;         // m: paddle half width, half thickness, ball radius
const G = 9.81, MU = 0.3;
const RESTITUTION = 0.88, BOUNCE_THRESHOLD = 0.5;             // measured in the PhysX drop test; slower hits (m/s) don't rebound
export const DEAD = 0, BOUNCY = 1;                            // the contact as MuJoCo-Warp solves it, and as PhysX does
const LIMIT = [0.15, 0.35, 0.35];                              // m, rad, rad
const KP = [2000, 20, 20], KD = [37, 0.2, 0.2], FMAX = [50, 5, 5];
const INERTIA = [0.17, 5.03e-4, 5.03e-4];                      // kg, kg m^2, kg m^2

export class Policy {
  // weights: Float32Array laid out as mean[15], std[15], then weight and bias of each layer.
  constructor(weights, sizes = [15, 96, 96, 3]) {
    let at = 0;
    const take = (n) => weights.subarray(at, (at += n));
    this.mean = take(15);
    this.std = take(15);
    this.layers = sizes.slice(1).map((n, i) => ({ w: take(n * sizes[i]), b: take(n), x: new Float64Array(n) }));
  }

  act(obs) {
    let x = obs.map((v, i) => (v - this.mean[i]) / (this.std[i] + 0.01));
    this.layers.forEach(({ w, b, x: out }, l) => {
      const n = x.length, last = l === this.layers.length - 1;
      for (let i = 0; i < out.length; i++) {
        let s = b[i];
        for (let j = 0; j < n; j++) s += w[i * n + j] * x[j];
        out[i] = last || s > 0 ? s : Math.exp(s) - 1;          // ELU
      }
      x = out;
    });
    return x;
  }
}

export class Paddle {
  constructor(policy, random = Math.random) {
    this.policy = policy;
    this.random = random;
    this.reset();
  }

  reset() {
    const u = (a, b) => a + (b - a) * this.random();
    this.q = [0, 0, 0]; this.qd = [0, 0, 0]; this.action = [0, 0, 0];
    this.p = [u(-0.02, 0.02), u(-0.02, 0.02), TOP + RADIUS + u(0.2, 0.4)];
    this.v = [0, 0, 0]; this.w = [0, 0, 0];
    this.bounces = 0; this.time = 0; this.lost = false; this.was = null;
  }

  // One policy step: look, decide, then four physics steps.
  step(contact) {
    if (!this.lost) this.action = Array.from(this.policy.act([...this.p, ...this.v, ...this.q, ...this.qd, ...this.action]));
    const before = this.v[2];
    for (let i = 0; i < DECIMATION; i++) this.physics(contact);
    this.time += DT * DECIMATION;
    if (this.lost) return;
    if (before < 1 && this.v[2] >= 1) this.bounces++;           // the project's rule: leaves the paddle at 1 m/s or more
    this.lost = this.p[2] < this.q[0] || Math.abs(this.p[0]) > HALF || Math.abs(this.p[1]) > HALF;
  }

  physics(contact) {
    const { q, qd, p, v, w } = this;
    // Joint servos. Damping and stiffness are taken at the end of the step, which keeps these stiff gains stable.
    for (let i = 0; i < 3; i++) {
      const target = (this.lost ? 0 : this.action[i]) * LIMIT[i], m = INERTIA[i];
      const next = (m * qd[i] + DT * KP[i] * (target - q[i])) / (m + DT * KD[i] + DT * DT * KP[i]);
      const most = (FMAX[i] / m) * DT;
      qd[i] += Math.max(-most, Math.min(most, next - qd[i]));
      const to = q[i] + DT * qd[i], stop = Math.max(-LIMIT[i], Math.min(LIMIT[i], to));
      if (stop !== to) qd[i] = (stop - q[i]) / DT;
    }
    v[2] -= G * DT;
    this.collide(contact);
    for (let i = 0; i < 3; i++) { q[i] += DT * qd[i]; p[i] += DT * v[i]; }
  }

  collide(contact) {
    const { q, qd, p, v, w } = this;
    const sr = Math.sin(q[1]), cr = Math.cos(q[1]), sp = Math.sin(q[2]), cp = Math.cos(q[2]);
    const n = [sp, -sr * cp, cr * cp];                          // the paddle's normal
    const d = [p[0], p[1], p[2] - q[0]];                        // ball from the paddle's centre
    const height = dot(d, n), gap = height - TOP - RADIUS;
    if (height < 0) return;
    const along = d[0] * cp + d[1] * sr * sp - d[2] * cr * sp, across = d[1] * cr + d[2] * sr;
    if (Math.abs(along) > HALF || Math.abs(across) > HALF) return;
    const at = d.map((x, i) => x - n[i] * (height - TOP));      // contact point, from the paddle's centre
    const spin = [qd[1], qd[2] * cr, qd[2] * sr], turn = cross(spin, at);
    const arm = n.map((x) => -RADIUS * x), roll = cross(w, arm);
    const rel = [v[0] + roll[0] - turn[0], v[1] + roll[1] - turn[1], v[2] + roll[2] - qd[0] - turn[2]];
    const vn = dot(rel, n);
    let jn;
    if (contact === DEAD) {
      // MuJoCo's default contact (solref 0.02 1, solimp 0.9 0.95 0.001): a critically damped spring that can only push.
      if (gap >= 0) { this.was = null; return; }
      const free = this.was === null ? 0 : (vn - this.was) / DT;       // acceleration without the contact
      const give = 0.9 + 0.05 * Math.min(1, -gap / 0.001), t = 0.95 * 0.02;
      jn = DT * give * (-(2 / t) * (vn - free * DT) - gap / (t * t) - free);
      if (jn <= 0) { this.was = vn; return; }
      this.was = vn + jn;
    } else {
      // PhysX with restitution: an instant rebound, placed at the moment of impact within the step.
      if (gap + vn * DT >= 0) return;
      const out = vn < -BOUNCE_THRESHOLD ? RESTITUTION * -vn : 0;
      jn = out - vn;
      const fix = gap > 0 ? -gap + (out * gap) / vn : -gap * 0.2;
      for (let i = 0; i < 3; i++) p[i] += fix * n[i];
    }
    // Friction on a solid sphere: full stick needs 2/7 of the sliding speed.
    const slide = rel.map((x, i) => x - vn * n[i]), speed = Math.hypot(...slide);
    const jt = speed > 1e-9 ? Math.min(MU * jn, (speed * 2) / 7) / speed : 0;
    const j = n.map((x, i) => x * jn - slide[i] * jt), twist = cross(arm, j);
    for (let i = 0; i < 3; i++) { v[i] += j[i]; w[i] += twist[i] / (0.4 * RADIUS * RADIUS); }
  }
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
