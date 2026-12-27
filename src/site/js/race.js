// A small model of the transactional stock hold: two checkout requests for the last unit in stock.
// Whichever arrives first takes the hold; the other is rejected. The visitor sends them.

const NS = 'http://www.w3.org/2000/svg';
const TRAVEL = 950;   // ms for a request to reach the unit
const HOLD = 2800;    // ms the hold lasts before the model resets
const LABEL = { a: 'Checkout A', b: 'Checkout B' };

export function initRace({ still }) {
  const race = document.querySelector('[data-race]');
  if (!race) return;
  const board = race.querySelector('.race__board');
  const svg = race.querySelector('.race__lines');
  const goal = race.querySelector('[data-race-goal]');
  const status = race.querySelector('.race__status');
  const senders = { a: race.querySelector('[data-race-in="a"]'), b: race.querySelector('[data-race-in="b"]') };

  const paths = {};
  const flying = { a: false, b: false };
  let holder = null;
  let releaseTimer = 0;
  let inView = false;

  // The two fibres, drawn from each checkout to the unit. Measured, so they follow any layout.
  function draw() {
    const box = board.getBoundingClientRect();
    const g = goal.getBoundingClientRect();
    const end = [g.left - box.left, g.top + g.height / 2 - box.top];
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    svg.replaceChildren();
    for (const side of ['a', 'b']) {
      const r = senders[side].getBoundingClientRect();
      const start = [r.right - box.left, r.top + r.height / 2 - box.top];
      const mid = (start[0] + end[0]) / 2;
      const d = `M${start[0]},${start[1]} C${mid},${start[1]} ${mid},${end[1]} ${end[0]},${end[1]}`;
      // Each fibre is a soft halo under a thin bright core, like the strands on the rest of the page.
      const halo = line(d, 'rgba(243,213,138,.16)', 7);
      halo.style.filter = 'blur(3px)';
      const path = line(d, 'rgba(243,213,138,.6)', 1.3);
      svg.append(halo, path);
      paths[side] = path;
    }
  }

  function line(d, stroke, width) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', stroke);
    path.setAttribute('stroke-width', String(width));
    path.setAttribute('stroke-linecap', 'round');
    return path;
  }

  // A request is a pulse of light: a bright head with a tail that follows it along the fibre.
  function pulse(side) {
    const path = paths[side];
    const length = path.getTotalLength();
    const tail = Math.min(64, length * 0.3);
    const body = line(path.getAttribute('d'), '#FFF6E8', 2.6);
    body.setAttribute('stroke-dasharray', `${tail} ${length + tail}`);
    const head = document.createElementNS(NS, 'circle');
    head.setAttribute('r', '3.6');
    const group = document.createElementNS(NS, 'g');
    group.append(body, head);
    svg.append(group);
    let from = 0;
    const colour = (fill, glow) => { body.setAttribute('stroke', fill); head.setAttribute('fill', fill); group.style.filter = `drop-shadow(0 0 7px ${glow})`; };
    const place = (t) => {
      const at = length * t;
      const p = path.getPointAtLength(at);
      head.setAttribute('cx', p.x);
      head.setAttribute('cy', p.y);
      // The tail lies behind the head: towards the checkout on the way out, towards the unit on the way back.
      const back = t >= from ? Math.max(0, at - tail) : at;
      const shown = t >= from ? at - back : Math.min(tail, length - at);
      body.setAttribute('stroke-dasharray', `${shown} ${length + tail}`);
      body.setAttribute('stroke-dashoffset', String(-back));
      from = t;
    };
    colour('#FFF6E8', 'rgba(255,246,232,.95)');
    place(0);
    return { dot: group, place, colour };
  }

  // Moves a pulse along its fibre from one end to the other and resolves when it gets there.
  function run(place, from, to, ms) {
    if (still) { place(to); return Promise.resolve(); }
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        place(from + (to - from) * eased);
        if (t < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  }

  function release() {
    holder = null;
    delete goal.dataset.state;
    delete status.dataset.state;
    status.textContent = 'Hold released. Send both again.';
  }

  async function send(side) {
    if (flying[side] || !paths[side]) return;
    flying[side] = true;
    const { dot, place, colour } = pulse(side);
    await run(place, 0, 1, TRAVEL);
    if (holder === null) {
      // First to arrive: this request takes the hold.
      holder = side;
      goal.dataset.state = 'held';
      status.dataset.state = 'held';
      status.textContent = `Hold granted to ${LABEL[side]}.`;
      colour('#6FE3A5', 'rgba(111,227,165,.95)');
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(release, HOLD);
      setTimeout(() => dot.remove(), 500);
    } else {
      // The unit is already held: this request is rejected and goes back the way it came.
      status.textContent = holder === side ? `${LABEL[side]} already holds the unit.` : `Hold granted to ${LABEL[holder]}. ${LABEL[side]} rejected: out of stock.`;
      colour('#FF6A5C', 'rgba(255,106,92,.95)');
      await run(place, 1, 0, TRAVEL * 0.9);
      dot.remove();
    }
    flying[side] = false;
  }

  for (const side of ['a', 'b']) senders[side].addEventListener('click', () => send(side));

  // A and L send the two requests from the keyboard, so both can be pressed at once.
  addEventListener('keydown', (e) => {
    if (!inView || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    const key = e.key.toLowerCase();
    if (key === 'a') send('a');
    if (key === 'l') send('b');
  });

  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; }, { threshold: 0.4 }).observe(race);
  new ResizeObserver(draw).observe(board);
  document.fonts.ready.then(draw);
  draw();
}
