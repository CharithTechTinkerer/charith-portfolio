// The menu that is always there: a sheet with every project, the other sections and the CV.

export function initMenu() {
  const menu = document.getElementById('menu');
  const open = document.querySelector('.bar__menu');
  const close = menu.querySelector('.menu__close');
  const sheet = menu.querySelector('.menu__sheet');
  let shown = false;

  const focusable = () => [...sheet.querySelectorAll('a, button')];

  function show() {
    if (shown) return;
    shown = true;
    menu.hidden = false;
    open.setAttribute('aria-expanded', 'true');
    document.documentElement.style.overflow = 'hidden';
    // The class is added a frame later so the sheet slides in instead of appearing.
    requestAnimationFrame(() => requestAnimationFrame(() => menu.classList.add('is-open')));
    close.focus({ preventScroll: true });
  }

  function hide(returnFocus = true) {
    if (!shown) return;
    shown = false;
    menu.classList.remove('is-open');
    open.setAttribute('aria-expanded', 'false');
    document.documentElement.style.overflow = '';
    const done = () => { if (!shown) menu.hidden = true; };
    menu.addEventListener('transitionend', done, { once: true });
    setTimeout(done, 400);
    if (returnFocus) open.focus({ preventScroll: true });
  }

  // The sheet marks where the visitor is, so it also works as a map of the page.
  const links = new Map();
  for (const a of sheet.querySelectorAll('a[href^="#"]')) {
    const target = document.getElementById(a.getAttribute('href').slice(1));
    if (target) links.set(target, a);
  }
  let current = null;
  const spot = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      if (current) current.removeAttribute('aria-current');
      current = links.get(entry.target);
      current.setAttribute('aria-current', 'true');
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  for (const target of links.keys()) spot.observe(target);

  open.addEventListener('click', () => (shown ? hide() : show()));
  close.addEventListener('click', () => hide());
  // A click on the dimmed page beside the sheet closes it.
  menu.addEventListener('click', (e) => { if (e.target === menu) hide(); });
  // Choosing a destination closes the sheet and lets the link do its work.
  sheet.addEventListener('click', (e) => { if (e.target.closest('a')) hide(false); });

  addEventListener('keydown', (e) => {
    if (!shown) return;
    if (e.key === 'Escape') { hide(); return; }
    if (e.key !== 'Tab') return;
    // Keep the keyboard inside the sheet while it is open.
    const items = focusable();
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
