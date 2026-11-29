/*
 * Layer viewer: registered images stacked in one frame, chosen with a
 * segmented control whose thumb can be dragged to blend between neighbours.
 *
 * The thumb tracks the pointer 1:1, squeezes against the ends of the track
 * instead of stopping dead, and on release is thrown to the segment its
 * momentum is heading for. Selection is always a spring, so a new choice made
 * mid-flight simply redirects it.
 */
import { Spring, VelocityTracker, project, rubberband, reducedMotion } from './spring.js';

const DRAG_THRESHOLD = 4; // px of travel before a press becomes a drag
const FLICK = 0.5; // segments per second; above this a release carries momentum

export function initLayers(root) {
  const control = root.querySelector('.segmented');
  const thumb = control.querySelector('.segmented-thumb');
  const segments = Array.from(control.querySelectorAll('.segment'));
  const layers = Array.from(root.querySelectorAll('.layer'));
  const labels = Array.from(root.querySelectorAll('.layer-label span'));
  const notes = Array.from(root.querySelectorAll('.layers-notes p'));
  const last = segments.length - 1;
  const clamp = t => Math.min(Math.max(t, 0), last);

  let selected = Math.max(0, segments.findIndex(segment => segment.getAttribute('aria-checked') === 'true'));
  let nearest = -1;
  let drag = null;
  let lastPointerCommit = 0;

  // One weight per layer. They always sum to one, so any mix is a proper blend
  // and a jump between the outer choices never flashes the one in between.
  const paintLayers = () => {
    let below = weights[0].value;
    for (let i = 1; i < layers.length; i += 1) {
      const weight = Math.max(weights[i].value, 0);
      below += weight;
      layers[i].style.opacity = below > 0.001 ? Math.min(weight / below, 1) : 0;
    }
  };
  const weights = layers.map((_, index) => new Spring(index === selected ? 1 : 0, { response: 0.3, precision: 0.002, onChange: () => paintLayers() }));
  const blendTo = (target, response) => weights.forEach((weight, index) => weight.to(target(index), { response }));

  const paintThumb = t => {
    const inside = clamp(t);
    const past = t - inside;
    const squeeze = 1 - 0.3 * rubberband(Math.abs(past), 1);
    thumb.style.transformOrigin = past < 0 ? 'left center' : 'right center';
    thumb.style.transform = `translateX(${inside * 100}%) scaleX(${squeeze})`;

    const index = Math.round(inside);
    if (index !== nearest) {
      nearest = index;
      labels.forEach((label, i) => label.toggleAttribute('data-current', i === index));
      notes.forEach((note, i) => note.toggleAttribute('data-current', i === index));
    }
    // While dragging, the picture follows the thumb rather than the committed choice.
    if (drag?.moved) blendTo(i => Math.max(0, 1 - Math.abs(inside - i)), 0.12);
  };
  const position = new Spring(selected, { response: 0.35, precision: 0.0005, onChange: paintThumb });

  const select = (index, { velocity, focus = false } = {}) => {
    selected = index;
    segments.forEach((segment, i) => {
      segment.setAttribute('aria-checked', String(i === index));
      segment.tabIndex = i === index ? 0 : -1;
    });
    // Keep focus on the checked segment, including after a drag that began on another one.
    if (focus || control.contains(document.activeElement)) segments[index].focus({ preventScroll: true });
    if (reducedMotion.matches) {
      position.set(index);
    } else {
      // Bounce only when the gesture itself carried momentum.
      const flicked = Math.abs(velocity ?? 0) > FLICK;
      position.to(index, { velocity, damping: flicked ? 0.8 : 1, response: flicked ? 0.3 : 0.35 });
    }
    blendTo(i => (i === index ? 1 : 0), 0.3);
  };

  const measure = () => {
    const rect = control.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(control).paddingLeft);
    return { left: rect.left + pad, segment: (rect.width - 2 * pad) / segments.length };
  };

  control.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const track = measure();
    const thumbLeft = track.left + clamp(position.value) * track.segment;
    const onThumb = event.clientX >= thumbLeft && event.clientX <= thumbLeft + track.segment;
    drag = {
      id: event.pointerId,
      startX: event.clientX,
      track,
      // Keep the point that was grabbed under the pointer; a press elsewhere pulls the thumb's centre to it.
      grab: onThumb ? event.clientX - thumbLeft : track.segment / 2,
      chasing: !onThumb,
      moved: false,
      tracker: new VelocityTracker(),
    };
    drag.tracker.add(event.clientX, 0, event.timeStamp);
    control.setPointerCapture(event.pointerId);
    if (onThumb) control.classList.add('is-pressed');
  });

  control.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.tracker.add(event.clientX, 0, event.timeStamp);
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD) return;
      drag.moved = true;
      control.classList.add('is-pressed');
    }
    const t = (event.clientX - drag.grab - drag.track.left) / drag.track.segment;
    if (drag.chasing && !reducedMotion.matches) {
      // The thumb was elsewhere: let it catch up to the pointer, then lock on.
      position.to(t, { response: 0.15, damping: 1 });
      if (Math.abs(position.value - t) < 0.03) drag.chasing = false;
    } else {
      position.set(t);
    }
  });

  const release = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, track, tracker } = drag;
    drag = null;
    control.classList.remove('is-pressed');
    if (control.hasPointerCapture(event.pointerId)) control.releasePointerCapture(event.pointerId);

    if (event.type === 'pointercancel') {
      // The browser took the gesture (a scroll): fall back to the committed choice.
      if (moved) select(selected);
      return;
    }
    lastPointerCommit = performance.now();
    if (!moved) {
      select(Math.round(clamp(Math.floor((event.clientX - track.left) / track.segment))));
      return;
    }
    // Land where the gesture is heading, not where the pointer happened to lift.
    const velocity = tracker.velocity(event.timeStamp).x / track.segment;
    const landing = position.value + project(velocity * track.segment, 0.99) / track.segment;
    select(Math.round(clamp(landing)), { velocity });
  };
  control.addEventListener('pointerup', release);
  control.addEventListener('pointercancel', release);

  segments.forEach((segment, index) => {
    // Keyboard and assistive-technology activation. Pointer taps were handled on release.
    segment.addEventListener('click', () => {
      if (performance.now() - lastPointerCommit > 500) select(index);
    });
    segment.addEventListener('keydown', event => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : step ? clamp(selected + step) : null;
      if (next === null) return;
      event.preventDefault();
      select(next, { focus: true });
    });
  });

  position.set(selected);
  paintLayers();
}
