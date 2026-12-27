// The solution diagram of PearlyQ: one order followed through the platform in six steps.
// At rest every line is quiet. The visitor places an order and one pulse of light walks the six steps,
// or points at a single step to light only its part. Nothing here starts by itself.

const NARROW = '(max-width: 1080px)';   // from here down the drawing gives way to the steps on one vertical line
const PACE = 0.3;      // drawing units the pulse covers per ms
const HOLD = 1900;     // ms a step stays lit once the pulse has arrived, so its words can be read
const REST = 240;      // ms of quiet between two steps
const DROP = 460;      // ms the pulse takes down the vertical line, from one number to the next
const GLOW = 1600;     // ms the whole path glows when the order is through
const SETTLE = 520;    // ms given to the page to bring the drawing into view before the pulse sets off
const HEAD = 18;       // drawing units of the bright head that leads a line while it is drawn
const LABEL = { idle: 'Place an order', busy: 'Order on its way', again: 'Place another order' };

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function initFlow({ still }) {
  const flow = document.querySelector('[data-flow]');
  if (!flow) return;
  const go = flow.querySelector('[data-flow-go]');
  const map = flow.querySelector('.flow__map');
  const now = flow.querySelector('.flow__now');
  const narrow = matchMedia(NARROW);
  const boxes = {};
  for (const box of flow.querySelectorAll('[data-part]')) boxes[box.dataset.part] = box;

  // Each step: its button, its marks on the drawing, its parts in the narrow layout and the lit copies of its lines.
  const runs = [...flow.querySelectorAll('.flow__run')];
  const steps = [...flow.querySelectorAll('.flow__step')].map((item) => {
    const n = item.dataset.step;
    const legs = [];
    for (const core of runs.filter((run) => run.dataset.step === n)) {
      // A lit line is three strokes on one path: a halo, the core, and a short head that leads while it is drawn.
      const halo = core.cloneNode();
      const head = core.cloneNode();
      halo.classList.add('flow__run--halo');
      head.classList.add('flow__run--head');
      core.before(halo);
      core.after(head);
      const parts = core.dataset.parts.split(' ').map((entry) => {
        const [name, at] = entry.split(':');
        return { box: boxes[name], at: Number(at) };
      });
      // Lines with the same data-seq are drawn together, like the two that leave the notification service.
      const group = Number(core.dataset.seq) - 1;
      (legs[group] = legs[group] || []).push({ core, halo, head, parts, tip: 0 });
    }
    return {
      item,
      legs,
      button: item.querySelector('button'),
      marks: [...flow.querySelectorAll(`.flow__dot[data-step="${n}"], .flow__tip[data-steps~="${n}"]`)],
      chain: [...item.querySelectorAll('.flow__chain span')],
    };
  });

  let ticket = 0;        // every new show takes a ticket; an older one that meets a newer ticket stops
  let running = false;   // an order is on its way
  let shown = null;      // the one step lit now, outside an order
  let hovered = null;
  let focused = null;
  let pinned = null;     // the step the visitor chose to keep lit
  let follow = true;     // on the narrow layout the page keeps the running step in view, until the visitor scrolls

  const wait = (ms, mine) => new Promise((done) => setTimeout(() => done(mine === ticket), ms));
  const letGo = () => { follow = false; };

  function clear() {
    for (const lit of flow.querySelectorAll('.is-on, .is-passing')) lit.classList.remove('is-on', 'is-passing');
  }

  // How much of a lit line is drawn, from 0 to 1. Each box lights as the line reaches it.
  function place(leg, t, moving) {
    const left = String(100 - 100 * t);
    leg.halo.style.strokeDashoffset = left;
    leg.core.style.strokeDashoffset = left;
    leg.head.style.strokeDashoffset = String(leg.tip - 100 * t);
    leg.halo.classList.add('is-on');
    leg.core.classList.add('is-on');
    leg.head.classList.toggle('is-on', moving);
    for (const part of leg.parts) if (t >= part.at) part.box.classList.add('is-on');
  }

  // Draws one lit line from its start to its end and resolves when it gets there, or when a newer show takes over.
  function draw(leg, pace, mine) {
    const length = leg.core.getTotalLength();
    const ms = clamp(length / (PACE * pace), 300, 1400);
    leg.tip = (HEAD / length) * 100;
    leg.head.style.strokeDasharray = `${leg.tip} 200`;
    return new Promise((done) => {
      const t0 = performance.now();
      const frame = (time) => {
        if (mine !== ticket) { done(); return; }
        const t = clamp((time - t0) / ms, 0, 1);
        place(leg, ease(t), t < 1);
        if (t < 1) requestAnimationFrame(frame); else done();
      };
      requestAnimationFrame(frame);
    });
  }

  // Lights one step: its number and its words, then its lines one after another, each box as its line arrives.
  // A pace of 0 shows everything at once; a higher pace draws faster. Resolves false when a newer show took over.
  async function show(step, mine, pace) {
    step.item.classList.add('is-on');
    for (const mark of step.marks) mark.classList.add('is-on');
    if (narrow.matches) {
      for (const box of step.chain) {
        box.classList.add('is-on');
        if (pace && !(await wait(190 / pace, mine))) return false;
      }
      return true;
    }
    for (const group of step.legs) {
      if (pace) await Promise.all(group.map((leg) => draw(leg, pace, mine)));
      else for (const leg of group) place(leg, 1, false);
      if (mine !== ticket) return false;
    }
    return true;
  }

  // Says which step the order has reached: for the eye, beside the drawing, and for a screen reader.
  function tell(step) {
    if (!step) { now.replaceChildren(); return; }
    const [n, title, words] = [...step.button.children].map((el) => el.textContent);
    const number = document.createElement('i');
    const name = document.createElement('b');
    number.textContent = n;
    name.textContent = `${title}.`;
    now.replaceChildren(number, ' ', name, ' ', words);
  }

  function label(state) {
    go.textContent = LABEL[state];
    if (state === 'busy') go.setAttribute('aria-disabled', 'true'); else go.removeAttribute('aria-disabled');
  }

  function pin(step) {
    pinned = step;
    for (const each of steps) each.button.setAttribute('aria-pressed', String(each === pinned));
  }

  // Outside an order one step can be lit alone: the one under the pointer, else the one in focus, else the one kept.
  function settle() {
    if (running) return;
    const want = hovered || focused || pinned;
    if (want === shown) return;
    const mine = ++ticket;
    clear();
    shown = want;
    // Without motion the whole path is lit at rest, so it goes quiet while one step is shown.
    if (still) flow.classList.toggle('is-quiet', Boolean(want));
    if (want) show(want, mine, still ? 0 : 2.4);
  }

  // Ends an order, whether it got through or was cut short, and goes back to rest.
  function finish(next) {
    ticket++;
    running = false;
    shown = null;
    removeEventListener('wheel', letGo);
    removeEventListener('touchmove', letGo);
    flow.classList.remove('is-running', 'is-glow');
    flow.classList.add('is-quiet');
    clear();
    tell(null);
    label(next);
    settle();
  }

  // One pulse of light walks the six steps. Each lights its lines, its boxes and its words, then goes quiet again.
  async function order() {
    if (running) return;
    const mine = ++ticket;
    running = true;
    shown = null;
    follow = true;
    pin(null);
    clear();
    flow.classList.add('is-running');
    label('busy');
    addEventListener('wheel', letGo, { passive: true });
    addEventListener('touchmove', letGo, { passive: true });

    // The whole drawing should be in view when the pulse sets off. A few pixels under the bar are not worth a scroll.
    const top = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    if (!narrow.matches && (map.getBoundingClientRect().bottom > innerHeight + 1 || flow.getBoundingClientRect().top < top - 12)) {
      flow.scrollIntoView({ block: 'start' });
      if (!(await wait(SETTLE, mine))) return;
    }

    for (const step of steps) {
      const last = step === steps[steps.length - 1];
      if (narrow.matches && follow) step.item.scrollIntoView({ block: 'nearest' });
      tell(step);
      if (!(await show(step, mine, 1)) || !(await wait(HOLD, mine))) return;
      clear();
      if (last) break;
      // On the narrow layout the pulse drops down the line to the next number.
      if (narrow.matches) step.item.classList.add('is-passing');
      if (!(await wait(narrow.matches ? DROP : REST, mine))) return;
      step.item.classList.remove('is-passing');
    }

    // The order is through: the whole path glows once.
    tell(null);
    flow.classList.remove('is-quiet', 'is-running');
    flow.classList.add('is-glow');
    if (!(await wait(GLOW, mine))) return;
    finish('again');
  }

  // A step lights for the pointer and for the keyboard, and a click or a tap keeps it lit until the next one.
  const keyboardFocus = (el) => { try { return el.matches(':focus-visible'); } catch (error) { return true; } };
  for (const step of steps) {
    const { button } = step;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') { hovered = step; settle(); } });
    button.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') { hovered = null; settle(); } });
    button.addEventListener('focus', () => { if (keyboardFocus(button)) { focused = step; settle(); } });
    button.addEventListener('blur', () => { focused = null; settle(); });
    button.addEventListener('click', () => {
      // Choosing a step takes over from an order that is still running.
      if (running) finish('idle');
      pin(pinned === step ? null : step);
      settle();
    });
  }

  // An order stops when the diagram leaves the screen. At rest nothing moves, so there is nothing else to stop.
  new IntersectionObserver(([entry]) => { if (!entry.isIntersecting && running) finish('idle'); }).observe(flow);

  // Crossing between the drawing and the vertical line: whatever is lit is lit again in the new layout.
  narrow.addEventListener('change', () => {
    if (running) { finish('idle'); return; }
    ticket++;
    clear();
    shown = null;
    settle();
  });

  flow.classList.add('is-live');
  // Without motion there is no pulse, so no button and no line inviting to press it: the whole path stays lit, as it is without scripts.
  if (still) return;
  flow.classList.add('is-quiet');
  for (const piece of [go, now, flow.querySelector('.flow__hint')]) piece.hidden = false;
  go.addEventListener('click', () => { if (!running) order(); });
}
