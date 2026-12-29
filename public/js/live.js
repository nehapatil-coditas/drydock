// Small pictures that come alive while the pointer or the keyboard is on their link.
import { drawing } from './how/art.js';
import { calm } from './sound.js';
import { esc } from './viz.js';

export const pic = (kind, text = '', status = 'ok') => `<i class="place is-${status}" data-live="${kind}" data-text="${esc(text)}" data-status="${status}">${drawing(kind, [status, text], {})}</i>`;

// The picture of each topic: a drawing, and the text it shows.
const TOPICS = { start: ['laptop'], linux: ['server'], git: ['hub'], docker: ['container', 'image'], kubernetes: ['loop', '3 of 3'], cicd: ['factory'], aws: ['cloud', 'server'], terraform: ['plan'], monitoring: ['bell'], incident: ['hourglass', 'FIRING', 'bad'] };
export const topicPic = (id, status) => { const [kind, text, own] = TOPICS[id]; return pic(kind, text, own ?? status); };

export function liven(root) {
  const find = (e) => { const host = e.target.closest?.('a, summary'); return [host, host?.querySelector('[data-live]')]; };
  const show = (el, on) => {
    if (el.classList.contains('is-live') === on) return;
    const { live, text, status } = el.dataset;
    el.classList.toggle('is-live', on);
    // What is broken stays broken. Everything else starts to work.
    const now = on && status === 'ok' ? 'work' : status;
    el.innerHTML = drawing(live, [now, text], {});
  };
  const start = (e) => { const el = find(e)[1]; if (el && !calm()) show(el, true); };
  const stop = (e) => { const [host, el] = find(e); if (el && !host.contains(e.relatedTarget)) show(el, false); };
  root.addEventListener('pointerover', start);
  root.addEventListener('focusin', start);
  root.addEventListener('pointerout', stop);
  root.addEventListener('focusout', stop);
}
