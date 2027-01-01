import { cupHero } from './cup.js';
import { paddleDemo } from './paddles.js';
import { armDemo } from './arm.js';

const run = (el, start) => start(el).catch((err) => { console.error(err); el.classList.add('no-scene'); });

// The hero starts at once. The demos further down wait until someone scrolls near them.
for (const [name, start] of [['.hero', cupHero], ['.paddles', paddleDemo], ['.arm', armDemo]]) {
  const el = document.querySelector(name);
  if (!el) continue;
  if (name === '.hero') { run(el, start); continue; }
  new IntersectionObserver(([e], io) => {
    if (e.isIntersecting) { io.disconnect(); run(el, start); }
  }, { rootMargin: '500px' }).observe(el);
}
