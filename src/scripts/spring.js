/*
 * Motion primitives shared by the interactive pieces.
 *
 * Springs are described the way a designer thinks about them: a damping ratio
 * (1 settles with no overshoot, lower bounces) and a response in seconds (how
 * quickly the value reaches its target). A spring has no duration. It can be
 * retargeted at any moment and continues from its live value and velocity, so
 * every animation built on it can be interrupted and reversed without a jump.
 */

const active = new Set();
let frame = 0;
let previous = 0;

const tick = now => {
  // After a hitch (a large image decoding, a background tab) pick up where the
  // motion was instead of skipping ahead.
  const dt = Math.min((now - previous) / 1000, 1 / 20);
  previous = now;
  active.forEach(spring => spring.advance(dt));
  frame = active.size ? requestAnimationFrame(tick) : 0;
};

export class Spring {
  constructor(value, { response = 0.4, damping = 1, precision = 0.01, onChange } = {}) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.response = response;
    this.damping = damping;
    this.precision = precision;
    this.onChange = onChange;
    this.onRest = undefined;
  }

  get atRest() {
    return !active.has(this);
  }

  /** Move with no animation, for values that track a pointer 1:1. */
  set(value) {
    active.delete(this);
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.onRest = undefined;
    this.onChange?.(value);
  }

  /** Head for a new target from wherever the value is now. Velocity carries over unless one is handed in. */
  to(target, { velocity, response, damping, onRest } = {}) {
    this.target = target;
    if (velocity !== undefined) this.velocity = velocity;
    if (response !== undefined) this.response = response;
    if (damping !== undefined) this.damping = damping;
    this.onRest = onRest;
    active.add(this);
    if (!frame) {
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  /** Exact solution of the damped oscillator over one frame, so motion does not depend on frame rate. */
  advance(dt) {
    const omega = (2 * Math.PI) / this.response;
    const zeta = Math.min(this.damping, 1);
    const x0 = this.value - this.target;
    const v0 = this.velocity;
    let x;
    let v;
    if (zeta === 1) {
      const c = v0 + omega * x0;
      const decay = Math.exp(-omega * dt);
      x = (x0 + c * dt) * decay;
      v = (v0 - omega * c * dt) * decay;
    } else {
      const damped = omega * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega * dt);
      const cos = Math.cos(damped * dt);
      const sin = Math.sin(damped * dt);
      const b = (v0 + zeta * omega * x0) / damped;
      x = decay * (x0 * cos + b * sin);
      v = -zeta * omega * x + decay * damped * (b * cos - x0 * sin);
    }

    if (Math.abs(x) < this.precision && Math.abs(v) < this.precision * 20) {
      active.delete(this);
      this.value = this.target;
      this.velocity = 0;
      this.onChange?.(this.value);
      const rested = this.onRest;
      this.onRest = undefined;
      rested?.();
      return;
    }
    this.value = this.target + x;
    this.velocity = v;
    this.onChange?.(this.value);
  }
}

/** Pointer velocity over the last moments of a gesture, in px per second. */
export class VelocityTracker {
  constructor() {
    this.samples = [];
  }

  add(x, y, time) {
    this.samples.push({ x, y, time });
    while (this.samples.length > 2 && time - this.samples[0].time > 100) this.samples.shift();
  }

  velocity(now) {
    const last = this.samples.at(-1);
    const first = this.samples.find(sample => last.time - sample.time <= 100);
    // A finger that paused before lifting has no momentum to hand off.
    if (!last || first === last || now - last.time > 80) return { x: 0, y: 0 };
    const seconds = (last.time - first.time) / 1000;
    if (seconds <= 0) return { x: 0, y: 0 };
    return { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds };
  }
}

/** How far a value travelling at `velocity` (per second) coasts before stopping, as scroll views decelerate. */
export const project = (velocity, decelerationRate = 0.998) =>
  ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);

/** Progressive resistance past a boundary: follows less the further it is pulled, approaching `dimension`. */
export const rubberband = (overshoot, dimension, constant = 0.55) =>
  (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
