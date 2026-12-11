// "Stop these reminders" (project 0034): the link in a setup reminder email opens #stop-reminders?f=<family>&t=<token>;
// we ask the function once, and say so plainly. No sign-in needed: the token is only good for that one family's reminders.
import { h } from './ui.js';
import { stopReminders } from './api.js';

export function stopPage() {
  const q = new URLSearchParams((location.hash.split('?')[1]) || '');
  const msg = h('p', { class: 'lead' }, 'One moment…');
  const box = h('section', { class: 'notfound' }, h('h1', {}, 'Setup reminders.'), msg);
  stopReminders(q.get('f') || '', q.get('t') || '')
    .then(() => { box.querySelector('h1').textContent = 'Done. No more reminders.'; msg.textContent = 'We won’t send you any more emails about building or sharing your family website. Sign-in codes and anything you ask for still arrive as usual.'; })
    .catch((e) => { box.querySelector('h1').textContent = 'That didn’t work.'; msg.textContent = e.message || 'Reply to the reminder email and we’ll stop them for you.'; });
  return box;
}
