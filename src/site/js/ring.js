// A small gold ring that follows the mouse below the home screen, where the pointer pulls the strands.
// On the home screen the lens is the pointer, so the ring stays away.

export function initRing() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const ring = document.createElement('div');
  ring.className = 'ring';
  ring.setAttribute('aria-hidden', 'true');
  document.body.append(ring);

  let x = 0, y = 0, tx = 0, ty = 0, moving = false;

  function frame() {
    x += (tx - x) * 0.3;
    y += (ty - y) * 0.3;
    ring.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    if (Math.abs(tx - x) + Math.abs(ty - y) > 0.2) requestAnimationFrame(frame); else moving = false;
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX;
    ty = e.clientY;
    const over = e.target instanceof Element ? e.target : null;
    const onHome = !!(over && over.closest('.stage'));
    const onMenu = !!(over && over.closest('.menu, .bar'));
    ring.classList.toggle('is-on', !onHome && !onMenu);
    // Over something that can be pressed or typed into, it shrinks to a dot and leaves the native pointer in charge.
    ring.classList.toggle('is-small', !!(over && over.closest('a, button, input, textarea, label')));
    if (!moving) { moving = true; requestAnimationFrame(frame); }
  }, { passive: true });

  document.addEventListener('pointerleave', () => ring.classList.remove('is-on'));
}
