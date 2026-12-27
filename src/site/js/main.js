// Starts everything on the page. The text and layout work without any of this; each part below is an extra.

import { initMenu } from './menu.js';
import { initReveals } from './reveals.js';
import { initShare } from './share.js';
import { initRace } from './race.js';
import { initFlow } from './flow.js';
import { initContact } from './contact.js';
import { initRing } from './ring.js';

const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The strands engine, once it has loaded. Parts that start earlier reach it through this.
let strands = null;

const note = (what) => (error) => { window.__errors.push(`${what}: ${error && error.message ? error.message : error}`); };
const guard = (what, start) => { try { return start(); } catch (error) { note(what)(error); return null; } };

guard('menu', () => initMenu());
guard('share', () => initShare((ids) => strands && strands.setLit(ids)));
guard('race', () => initRace({ still }));
guard('flow', () => initFlow({ still }));
guard('contact', () => initContact());
guard('ring', () => initRing());

// The bar gains its backing and the name once the home screen is left behind.
const stage = document.querySelector('.stage');
const markScrolled = () => root.classList.toggle('is-scrolled', scrollY > stage.offsetHeight * 0.72);
addEventListener('scroll', markScrolled, { passive: true });
markScrolled();

// The home screen and the strands are separate pieces that load on their own, so one failing never stops the other.
const heroReady = import('../hero/hero.js')
  .then((m) => m.initHero(stage))
  .then((hero) => hero && hero.ready)
  .catch(note('home'));

const strandsReady = import('../strands/index.js')
  .then((m) => {
    strands = m.createStrands(document.getElementById('strands'));
    window.__strands = strands;
    return strands.ready;
  })
  .catch(note('strands'));

// Text reveals and the scroll-driven opening of the PearlyQ fan need GSAP, which arrives from the CDN.
const motion = guard('reveals', () => initReveals({ still, burst: (p) => strands && strands.setBurst(p) }));

const settle = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
Promise.all([document.fonts.ready, heroReady, strandsReady])
  .then(() => { if (strands) strands.refresh(); if (motion) motion.refresh(); })
  .then(settle)
  .then(() => { window.__ready = true; });
