// The technology table: pick a technology and the projects that share it stay lit, on the page and in the strands.

const HOME = 'java'; // the one every project shares; the table rests on it

export function initShare(light) {
  const fan = document.querySelector('.fan');
  if (!fan) return;
  const say = fan.querySelector('.fan__say');
  const buttons = [...fan.querySelectorAll('thead button[data-tech]')];
  const rows = [...fan.querySelectorAll('tbody tr')];
  const name = (row) => row.querySelector('th a').textContent.trim();
  let chosen = HOME;

  function show(tech) {
    const on = rows.filter((row) => row.querySelector(`td[data-tech="${tech}"]`));
    // Java lights everything, so nothing needs dimming for it.
    if (tech === HOME) fan.removeAttribute('data-on'); else fan.dataset.on = tech;
    for (const row of rows) {
      row.classList.toggle('is-on', on.includes(row));
      for (const cell of row.querySelectorAll('td[data-tech]')) cell.classList.toggle('is-on', cell.dataset.tech === tech);
    }
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.tech === tech));
    const label = buttons.find((b) => b.dataset.tech === tech).textContent.trim();
    say.textContent = on.length === rows.length ? `${label}: all ${rows.length} projects.` : `${label}: ${on.map(name).join(', ')}.`;
    light(on.map((row) => row.dataset.project));
  }

  for (const b of buttons) {
    b.addEventListener('click', () => { chosen = chosen === b.dataset.tech ? HOME : b.dataset.tech; show(chosen); });
    // Pointing at a technology previews it; leaving returns to the chosen one.
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(b.dataset.tech); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(chosen); });
  }

  // The strands only follow the table while it is on screen; elsewhere they light by themselves.
  const watch = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) show(chosen); else light(null);
  }, { rootMargin: '-25% 0px -25% 0px' });
  watch.observe(fan);

  show(chosen);
  light(null);
}
