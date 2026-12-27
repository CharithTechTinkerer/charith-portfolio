// Text arrives as it is reached, and the PearlyQ fan opens as it scrolls into view.
// Uses GSAP when the CDN delivered it; without it everything is simply shown.

const SOFT = '.kicker, .sub, .lead, .facts > div, .stack, .visit, .race, .flow, .lines > li, .fan, .burst__numbers, .years, .label, .does li, .skills__head p, .gauges li, .career li, .creds li, .about__photo, .reach li, .form';

export function initReveals({ still, burst }) {
  const { gsap, ScrollTrigger, SplitText } = window;
  const main = document.querySelector('main');
  // The home screen animates itself; everything after it is handled here.
  // A piece inside another piece arrives with it, not a second time on its own.
  const found = new Set([...main.querySelectorAll(SOFT)].filter((el) => !el.closest('.stage')));
  const soft = [...found].filter((el) => { for (let p = el.parentElement; p; p = p.parentElement) if (found.has(p)) return false; return true; });
  const titles = [...main.querySelectorAll('.title')];

  if (still || !gsap || !ScrollTrigger) {
    burst(1);
    return { refresh() {} };
  }

  gsap.registerPlugin(ScrollTrigger);
  if (SplitText) gsap.registerPlugin(SplitText);

  // Quiet pieces fade up a short way, each once.
  for (const el of soft) el.classList.add('reveal');
  ScrollTrigger.batch(soft, {
    start: 'top 92%',
    once: true,
    // Only what is on screen arrives in sequence. Anything jumped past (a menu link, a reload half-way
    // down the page) is shown at once, so nothing is ever waiting to appear.
    onEnter: (batch) => {
      let seen = 0;
      for (const el of batch) {
        const box = el.getBoundingClientRect();
        const onScreen = box.bottom > 0 && box.top < innerHeight;
        if (onScreen) setTimeout(() => el.classList.add('is-in'), Math.min(seen++, 5) * 70);
        else el.classList.add('is-in');
      }
    },
  });

  // The last few pieces can sit below the trigger line when the page cannot scroll any further.
  ScrollTrigger.create({ start: 'max-=4', onEnter: () => soft.forEach((el) => el.classList.add('is-in')) });

  // Titles rise line by line from behind a mask.
  if (SplitText) {
    for (const title of titles) {
      SplitText.create(title, {
        type: 'lines',
        mask: 'lines',
        linesClass: 'title__line',
        autoSplit: true,
        // The mask is taller than the line (.title__line-mask), so the line starts further down.
        onSplit: (split) => gsap.from(split.lines, {
          yPercent: 130,
          duration: 0.95,
          ease: 'power3.out',
          stagger: 0.09,
          scrollTrigger: { trigger: title, start: 'top 88%', once: true },
        }),
      });
    }
  }

  // The fan follows the scroll: closed as it enters, fully open by the time it is centred.
  const field = document.querySelector('.burst');
  if (field) {
    burst(0);
    ScrollTrigger.create({
      trigger: field,
      start: 'top 82%',
      end: 'center 52%',
      scrub: 0.7,
      onUpdate: (self) => burst(self.progress),
      onLeave: () => burst(1),
    });
  }

  return { refresh: () => ScrollTrigger.refresh() };
}
