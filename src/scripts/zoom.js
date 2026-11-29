/*
 * Figure lightbox.
 *
 * A figure grows out of its place on the page and returns to it along the same
 * path. Position and scale are springs, so opening can be reversed mid-flight,
 * and the enlarged figure can be picked up at any moment: it follows the
 * pointer, and on release either settles back or is thrown home, depending on
 * where its momentum would carry it.
 */
import { Spring, VelocityTracker, project, reducedMotion } from './spring.js';

const DISMISS_DISTANCE = 140; // px the gesture must be heading past to dismiss
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);

export function initZoom() {
  const triggers = document.querySelectorAll('a[data-zoom]');
  if (!triggers.length || !window.HTMLDialogElement) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', 'Enlarged figure');
  dialog.innerHTML = `
    <div class="lightbox-scrim"></div>
    <img class="lightbox-image" alt="" draggable="false">
    <button class="lightbox-close" type="button" aria-label="Close"><svg class="icon" aria-hidden="true"><use href="#icon-close"/></svg></button>`;
  document.body.append(dialog);
  const scrim = dialog.querySelector('.lightbox-scrim');
  const image = dialog.querySelector('.lightbox-image');
  const closeButton = dialog.querySelector('.lightbox-close');

  let trigger = null;
  let source = null; // the inline image the figure came from
  let state = 'closed'; // 'open' | 'closing' | 'closed'
  let fit = null; // resting rectangle in the viewport
  let drag = null;

  const paint = () => {
    image.style.transform = `translate3d(${x.value}px, ${y.value}px, 0) scale(${scale.value})`;
  };
  const x = new Spring(0, { precision: 0.1, onChange: paint });
  const y = new Spring(0, { precision: 0.1, onChange: paint });
  const scale = new Spring(1, { precision: 0.0005, onChange: paint });
  const dim = new Spring(0, {
    precision: 0.002,
    onChange: value => {
      const opacity = Math.min(Math.max(value, 0), 1);
      scrim.style.opacity = opacity;
      closeButton.style.opacity = opacity;
      // With reduced motion the figure cross-fades in place instead of travelling.
      image.style.opacity = reducedMotion.matches ? opacity : 1;
    },
  });
  const pinched = () => (window.visualViewport?.scale ?? 1) > 1.01;

  const measureFit = () => {
    const width = dialog.clientWidth;
    const height = dialog.clientHeight;
    const pad = width < 736 ? 12 : 32;
    const aspect = source.naturalWidth / source.naturalHeight;
    const limit = Number(trigger.dataset.zoomWidth) || Infinity;
    const w = Math.min(width - 2 * pad, (height - 2 * pad) * aspect, limit);
    const h = w / aspect;
    fit = { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
    image.style.width = `${w}px`;
    image.style.height = `${h}px`;
  };

  const settle = ({ velocity, damping = 1 } = {}) => {
    x.to(fit.left, { velocity: velocity?.x, damping, response: 0.4 });
    y.to(fit.top, { velocity: velocity?.y, damping, response: 0.4 });
    scale.to(1, { damping: 1, response: 0.4 });
    dim.to(1, { response: 0.4 });
  };

  const finish = () => {
    if (state !== 'closing' || ![x, y, scale, dim].every(spring => spring.atRest)) return;
    state = 'closed';
    trigger.classList.remove('is-open');
    dialog.close();
    image.removeAttribute('src');
    trigger = null;
    source = null;
  };

  const open = link => {
    if (state !== 'closed') return;
    trigger = link;
    source = link.querySelector('img');
    if (!source.naturalWidth) return;
    const from = source.getBoundingClientRect();
    image.src = source.currentSrc || source.src;
    image.alt = source.alt;
    dialog.showModal();
    measureFit();
    state = 'open';

    if (reducedMotion.matches) {
      x.set(fit.left);
      y.set(fit.top);
      scale.set(1);
    } else {
      // Start exactly over the inline figure, then let go.
      x.set(from.left);
      y.set(from.top);
      scale.set(from.width / fit.width);
      trigger.classList.add('is-open');
    }
    dim.set(0);
    settle();

    // Swap in the full-resolution file once it has decoded, without a flash.
    const full = new Image();
    full.src = link.href;
    full.decode().then(() => {
      if (trigger === link && state !== 'closed') image.src = full.src;
    }).catch(() => {});
  };

  const close = velocity => {
    if (state !== 'open') return;
    state = 'closing';
    drag = null;
    dialog.classList.remove('is-dragging');
    const home = source.getBoundingClientRect();
    if (reducedMotion.matches || !home.width) {
      dim.to(0, { response: 0.3, onRest: finish });
      return;
    }
    // Back along the path it came by, carrying whatever speed the gesture had.
    x.to(home.left, { velocity: velocity?.x, damping: 1, response: 0.4, onRest: finish });
    y.to(home.top, { velocity: velocity?.y, damping: 1, response: 0.4, onRest: finish });
    scale.to(home.width / fit.width, { damping: 1, response: 0.4, onRest: finish });
    dim.to(0, { response: 0.4, onRest: finish });
  };

  triggers.forEach(link => {
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(link);
    });
  });

  closeButton.addEventListener('click', () => close());
  scrim.addEventListener('click', () => close());
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  // If the dialog is dismissed some other way, leave the page as it was.
  dialog.addEventListener('close', () => {
    trigger?.classList.remove('is-open');
    state = 'closed';
  });
  dialog.addEventListener('wheel', event => {
    if (!event.ctrlKey) event.preventDefault();
  }, { passive: false });
  dialog.addEventListener('keydown', event => {
    if (SCROLL_KEYS.has(event.key)) event.preventDefault();
  });

  image.addEventListener('pointerdown', event => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || state === 'closed' || pinched()) return;
    event.preventDefault();
    image.setPointerCapture(event.pointerId);
    state = 'open'; // catching it on the way out cancels the close
    // Hold it exactly where it is on screen, and remember which point of the figure was grabbed.
    x.set(x.value);
    y.set(y.value);
    scale.set(scale.value);
    dim.set(dim.value);
    drag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      localX: (event.clientX - x.value) / scale.value,
      localY: (event.clientY - y.value) / scale.value,
      startScale: scale.value,
      startDim: dim.value,
      tracker: new VelocityTracker(),
    };
    drag.tracker.add(event.clientX, event.clientY, event.timeStamp);
    dialog.classList.add('is-dragging');
  });

  image.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.tracker.add(event.clientX, event.clientY, event.timeStamp);
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    const progress = Math.min(distance / (dialog.clientHeight * 0.6), 1);
    // Shrinking and dimming with distance show where a release would lead.
    const s = drag.startScale * (1 - 0.3 * progress);
    scale.set(s);
    x.set(event.clientX - drag.localX * s);
    y.set(event.clientY - drag.localY * s);
    dim.to(drag.startDim * (1 - 0.6 * progress), { response: 0.15 });
  });

  const release = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { startX, startY, tracker } = drag;
    drag = null;
    dialog.classList.remove('is-dragging');
    if (image.hasPointerCapture(event.pointerId)) image.releasePointerCapture(event.pointerId);
    if (event.type === 'pointercancel') {
      settle();
      return;
    }
    const velocity = tracker.velocity(event.timeStamp);
    const heading = Math.hypot(
      event.clientX - startX + project(velocity.x),
      event.clientY - startY + project(velocity.y),
    );
    if (heading > DISMISS_DISTANCE) {
      close(velocity);
    } else {
      const thrown = Math.hypot(velocity.x, velocity.y) > 100;
      settle({ velocity, damping: thrown ? 0.8 : 1 });
    }
  };
  image.addEventListener('pointerup', release);
  image.addEventListener('pointercancel', release);

  // When the visitor has pinch-zoomed the page, give panning back to the browser.
  window.visualViewport?.addEventListener('resize', () => dialog.classList.toggle('is-pinched', pinched()));
  window.addEventListener('resize', () => {
    if (state !== 'open' || drag) return;
    measureFit();
    settle();
  });
}
