const VERSION = 'v3.06';   // change it in every file that mentions it, or the update won't install

// ---------- 1. YOUR DATA ----------
// Everything you type lives in "s". Same storage name and shape as the original planner.
const $ = id => document.getElementById(id);
const KEY = 'planner2027';
// "goals", "books", "balance" and "money" are no longer shown, but what you typed there is kept and backed up
const blank = () => ({ days: {}, money: {}, todos: [], goals: [], events: [], habits: [], books: [], quarterGoals: [], exercises: [], workouts: [], body: [], balance: {}, theme: { name: 'Green', tint: true } });
let s = blank();
let ref = null, busy = false, dirty = false;

const key = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => s.days[key(new Date())] ||= {};
const month = () => key(new Date()).slice(0, 7);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const toDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
function weekDates(offset = 0) {     // Monday to Sunday. 0 is this week, 1 is next week
  const now = new Date(), monday = addDays(now, -((now.getDay() + 6) % 7) + offset * 7);
  return [0, 1, 2, 3, 4, 5, 6].map(i => addDays(monday, i));
}

// Water is in litres. Days logged before this change were in glasses, counted here as 250 ml each
const WATER_GOAL = 3;
const litres = v => v?.litres ?? (v?.water || 0) * .25;
function addWater(n) { today().litres = Math.max(litres(today()) + n, 0); change(); }

// What counts for a day: a run or gym visit you entered yourself wins over Garmin's figure (kept in "g").
// Steps come from Garmin. Ones typed into older versions are only used where Garmin has none
const typed = x => x !== undefined && x !== null && x !== '';
function dayView(k) {
  const v = s.days[k] || {}, g = v.g || {};
  return { ...v, km: typed(v.km) ? v.km : g.km, steps: g.steps ?? v.steps, gym: !!v.gym || ((!!g.gym || worked(k)) && !v.noGym) };      // a logged workout counts as a gym visit
}

// Events look like { text, date: '2027-01-05', time: '18:30' }. An empty time means all day.
// To-dos can have a date and time too, but don't need either.
const byTime = (a, b) => (a.time || '').localeCompare(b.time || '');
const eventsOn = k => [...s.events.filter(e => e.date === k), ...phoneOn(k)].sort(byTime);      // yours, then your phone's
const todosOn = k => s.todos.filter(t => t.date === k).sort(byTime);
const isTodo = item => s.todos.includes(item);
const itemsOn = k => [...eventsOn(k), ...todosOn(k)].sort(byTime);   // both, in time order

// Counts days in a row. An unticked today doesn't break a streak until tomorrow.
function streak(isDone) {
  let d = new Date(), now = 0, best = 0, run = 0, last = null;
  if (!isDone(s.days[key(d)] || {})) d = addDays(d, -1);
  while (isDone(s.days[key(d)] || {})) { now++; d = addDays(d, -1); }
  for (const k of Object.keys(s.days).sort()) {
    if (!isDone(s.days[k])) continue;
    run = last && key(addDays(toDate(last), 1)) === k ? run + 1 : 1;
    best = Math.max(best, run); last = k;
  }
  return { now, best };
}

async function save() {
  const stored = store();              // in sync.js: saves here, and queues the change for your other devices
  if (!ref) {
    $('status').textContent = !stored ? 'Couldn’t save on this device' : syncLine() || 'Saved on this device only';
    sendSoon();
    return;
  }
  // Only used when the planner is opened inside Claude, as before
  dirty = true;
  if (busy) return;
  busy = true;
  try {
    while (dirty) { dirty = false; await ref.set(JSON.parse(JSON.stringify(s))); }
    $('status').textContent = 'Saved to your account';
  } catch (e) { $('status').textContent = 'Couldn’t sync. Saved on this device only.'; }
  busy = false;
}
function change() { render(); save(); }

// ---------- 2. DRAWING THE SCREEN ----------
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
function btn(className, text, label, onclick) {
  const b = el('button', className, text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  b.onclick = onclick;
  return b;
}
const checkBtn = t => btn('check', '', (t.done ? 'Mark not done: ' : 'Mark done: ') + t.text, () => { t.done = !t.done; change(); });

function eventRow(e) {
  const now = new Date(), clock = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const past = e.date < key(now) || (e.date === key(now) && e.time && e.time < clock);
  const li = el('li', past ? 'past' : '');
  li.append(el('span', 'time', e.time || 'All day'), btn('item', e.text, e.phone ? 'From your phone: ' + e.text : 'Edit event: ' + e.text, () => e.phone ? phoneInfo(e) : openSheet('event', e)));
  if (e.phone) li.append(el('small', 'from-phone', 'Phone'));
  return li;
}
function todoRow(t, canDelete) {
  const li = el('li', t.done ? 'done' : ''), text = btn('item text', t.text, 'Edit to-do: ' + t.text, () => openSheet('todo', t));
  if (canDelete && t.date && t.date < key(new Date()) && !t.done)
    text.append(el('span', 'late', 'Due ' + toDate(t.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })));
  if (t.time) text.prepend(el('span', 'at', t.time + ' '));
  li.append(checkBtn(t), text);
  if (canDelete) li.append(btn('del', '×', 'Delete: ' + t.text, () => { drop(s.todos, t); change(); }));
  return li;
}
const dayItems = k => itemsOn(k).map(x => isTodo(x) ? todoRow(x, false) : eventRow(x));

// To-dos for today: ones with no date, due today, or overdue
function todaysTodos() {
  const k = key(new Date());
  return s.todos.filter(t => !t.date || t.date === k || (t.date < k && !t.done));
}

function drawAgenda() {
  const now = new Date(), events = eventsOn(key(now)), todos = todaysTodos();
  $('agenda').replaceChildren(...(events.length ? events.map(eventRow) : [el('li', 'empty', 'No events today.')]));
  $('todos').replaceChildren(...(todos.length ? todos.map(t => todoRow(t, true)) : [el('li', 'empty', 'Nothing to do yet.')]));
  $('todosCount').textContent = todos.length ? todos.filter(t => t.done).length + ' of ' + todos.length : '';

  $('upcoming').textContent = '';
  for (let i = 1; i <= 7; i++) {
    const d = addDays(now, i), rows = dayItems(key(d));
    if (!rows.length) continue;
    const ul = el('ul');
    ul.append(...rows);
    $('upcoming').append(el('h3', '', (i === 1 ? 'Tomorrow, ' : '') + d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })), ul);
  }
  if (!$('upcoming').children.length) $('upcoming').append(el('p', 'empty', 'Nothing coming up. Add an event or a dated to-do.'));
}

function drawTop() {
  const saved = (s.days[key(new Date())] || {}).top || [];
  if (!$('top').children.length) for (let i = 0; i < 3; i++) {       // build the three lines once
    const li = el('li'), input = el('input');
    input.placeholder = ['Most important', 'Second', 'Third'][i];
    input.setAttribute('aria-label', 'Top 3, number ' + (i + 1));
    input.enterKeyHint = 'done';
    const slot = () => { const top = today().top ||= [{ text: '' }, { text: '' }, { text: '' }]; return top[i]; };
    input.onchange = () => { const t = slot(); t.text = input.value.trim(); if (!t.text) t.done = false; change(); };
    input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
    li.append(btn('check', '', '', () => { if (!input.value.trim()) return input.focus(); const t = slot(); t.text = input.value.trim(); t.done = !t.done; change(); }), input);
    $('top').append(li);
  }
  [...$('top').children].forEach((li, i) => {
    const t = saved[i] || { text: '' }, input = li.querySelector('input');
    li.className = t.done ? 'done' : '';
    li.querySelector('.check').setAttribute('aria-label', t.done ? 'Mark number ' + (i + 1) + ' not done' : 'Mark number ' + (i + 1) + ' done');
    if (document.activeElement !== input) input.value = t.text;
  });
  const set = saved.filter(t => t.text);
  $('topCount').textContent = set.length ? set.filter(t => t.done).length + ' of ' + set.length : '';
}

function addHabit(name) { s.habits.push({ id: linked() ? randomId() : Date.now().toString(36) + s.habits.length, name }); change(); }

function drawHabits() {
  const now = new Date(), box = $('habits'), done = (s.days[key(now)] || {}).habits || {};
  $('habitsCount').textContent = s.habits.length ? s.habits.filter(h => done[h.id]).length + ' of ' + s.habits.length + ' today' : '';
  box.textContent = '';
  if (!s.habits.length) {
    const ideas = el('div', 'ideas');
    for (const n of ['Stretch', 'Eat vegetables', 'No phone in bed', 'Walk outside']) ideas.append(btn('', '+ ' + n, '', () => addHabit(n)));
    box.append(el('p', 'empty', 'Tap an idea to start, or type your own.'), ideas);
  }
  for (const h of s.habits) {
    const row = el('div', 'habit'), name = el('div', 'name'), dots = el('div', 'dots');
    name.append(el('span', '', h.name), btn('del', '×', 'Delete habit: ' + h.name, () => {
      if (confirm('Delete "' + h.name + '" and its streak?')) { drop(s.habits, h); change(); }
    }));
    for (let i = -6; i <= 0; i++) {                    // the last 7 days, today on the right
      const d = addDays(now, i), k = key(d), on = !!s.days[k]?.habits?.[h.id];
      const dot = btn('dot', d.toLocaleDateString('en-GB', { weekday: 'narrow' }), h.name + ', ' + d.toLocaleDateString('en-GB', { weekday: 'long' }), () => {
        ((s.days[k] ||= {}).habits ||= {})[h.id] = !on; change();
      });
      dot.setAttribute('aria-pressed', on);
      dots.append(dot);
    }
    row.append(name, dots);
    box.append(row);
  }
  // Streaks: the water goal, then each habit
  $('streaks').replaceChildren(...[
    [WATER_GOAL + ' litres', v => litres(v) >= WATER_GOAL],
    ...s.habits.map(h => [h.name, v => !!v.habits?.[h.id]])
  ].map(([name, isDone]) => {
    const { now, best } = streak(isDone), li = el('li');
    li.append(el('span', 'badge' + (now ? ' on' : ''), now), el('span', '', name), el('small', '', 'Best ' + plural(best, 'day')));
    return li;
  }));
}

// The calendar grid. Each hour is 40 pixels tall, matching style.css.
const HOUR = 40;
let calStart = 6;                     // first hour shown; earlier if you have an earlier event
const toMins = t => +t.slice(0, 2) * 60 + +t.slice(3);
const toTime = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const dayName = k => toDate(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });

// Overlapping events share the width: gives each one a lane, and the number of lanes in its group
function lanes(events) {
  const out = []; let group = [], ends = [], groupEnd = 0;
  const finish = () => { group.forEach(g => g.of = ends.length); group = []; ends = []; };
  for (const e of events) {
    const start = toMins(e.time), end = start + Math.max(e.mins || 60, 30);
    if (group.length && start >= groupEnd) { finish(); groupEnd = 0; }
    let lane = ends.findIndex(x => x <= start);
    if (lane < 0) lane = ends.length;
    ends[lane] = end; groupEnd = Math.max(groupEnd, end);
    const g = { e, start, lane }; group.push(g); out.push(g);
  }
  finish();
  return out;
}

function block(item) {
  const type = isTodo(item) ? 'todo' : 'event';
  const now = new Date(), clock = toTime(now.getHours() * 60 + now.getMinutes());
  const past = type === 'event' && (item.date < key(now) || (item.date === key(now) && item.time && item.time < clock));
  const label = (type === 'event' ? 'Event: ' : 'To-do: ') + item.text + ', ' + dayName(item.date) + (item.time ? ', ' + item.time : '');
  const b = btn('block ' + type + (past ? ' past' : '') + (item.done ? ' done' : ''), '', label, e => {
    e.stopPropagation();
    if (item.phone) phoneInfo(item); else if (!justDropped()) openSheet(type, item);
  });
  b.append(el('span', '', item.text));
  if (item.phone) b.classList.add('phone'); else b.onpointerdown = e => startDrag(e, item, b);
  return b;
}

// Shrinks each event's text until it fits its box. If even the smallest size is too big, it ends in "…"
function fitText() {
  for (const b of $('calendar').querySelectorAll('.block')) {
    const t = b.firstChild, pad = getComputedStyle(b);
    const w = b.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
    const h = b.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom);
    if (w <= 0) return;                // the Week tab isn't showing
    const fits = () => Math.max(t.offsetWidth, t.scrollWidth) <= w + 1 && Math.max(t.offsetHeight, t.scrollHeight) <= h + 1;
    let size = innerWidth < 760 ? 12 : 14;
    t.style.fontSize = size + 'px';
    while (size > 9 && !fits()) t.style.fontSize = (size -= .5) + 'px';
    if (!fits()) {
      t.className = 'cut';
      t.style.webkitLineClamp = Math.max(1, Math.floor(h / (size * 1.15)));
    }
  }
}
let mapWide = innerWidth;      // the route is drawn to fit, so a new width needs a new drawing. Scrolling on a phone only changes the height
addEventListener('resize', () => { if (!drag) drawCalendar(); if (runsOpen() && innerWidth !== mapWide) { mapWide = innerWidth; drawRuns(); } });

function drawCalendar() {
  const dates = weekDates(weekOffset), keys = dates.map(key), now = new Date(), nowKey = key(now);
  const times = [...s.events, ...s.todos, ...keys.flatMap(phoneOn)].filter(e => e.time && keys.includes(e.date)).map(e => toMins(e.time));
  calStart = Math.min(6, ...times.map(m => Math.floor(m / 60)));

  $('calHead').replaceChildren(el('span'), ...dates.map(d => {
    const h = el('span', key(d) === nowKey ? 'now' : '', d.toLocaleDateString('en-GB', { weekday: 'short' }));
    h.append(el('b', '', d.getDate()));
    return h;
  }));
  const column = k => { const c = el('div', 'col' + (k === nowKey ? ' now' : '')); c.dataset.date = k; return c; };
  $('calAll').replaceChildren(el('small', '', 'All day'), ...keys.map(k => {
    const c = column(k);
    c.append(...itemsOn(k).filter(x => !x.time).map(block));
    return c;
  }));

  const hours = el('div', 'hours');
  for (let h = calStart; h < 24; h++) hours.append(el('span', '', String(h).padStart(2, '0')));
  $('calGrid').replaceChildren(hours, ...keys.map(k => {
    const c = column(k);
    for (const { e, start, lane, of } of lanes(itemsOn(k).filter(x => x.time))) {
      const b = block(e), top = (start / 60 - calStart) * HOUR;
      if (of > 1) b.classList.add('shared');
      b.style.top = top + 'px';
      b.style.height = Math.max(Math.min((e.mins || 60) / 60 * HOUR, (24 - calStart) * HOUR - top), 18) - 2 + 'px';
      b.style.left = lane / of * 100 + '%';
      b.style.width = 'calc(' + 100 / of + '% - 1px)';
      c.append(b);
    }
    const line = (now.getHours() + now.getMinutes() / 60 - calStart) * HOUR;
    if (k === nowKey && line >= 0) { const l = el('i'); l.id = 'nowLine'; l.style.top = line + 'px'; c.append(l); }
    return c;
  }));
  fitText();
}

let weekOffset = 0;                   // which week the Week tab is showing
function drawWeek() {
  const nowKey = key(new Date());
  $('thisWeek').textContent = weekOffset ? 'Back to this week' : 'This week';
  $('days').replaceChildren(...weekDates(weekOffset).map(d => {
    const k = key(d), items = dayItems(k);
    const li = el('li', k === nowKey ? 'now' : ''), body = el('div', 'body');
    if (!items.length) body.append(el('div', 'log', '–'));
    else { const ul = el('ul'); ul.append(...items); body.append(ul); }
    const label = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    li.append(el('b', '', d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })), body, btn('del', '+', 'Add to ' + label, () => openSheet('event', null, k)));
    return li;
  }));
}

// ---- Steps today ----
const STEP_GOAL = 10000;
function drawSteps() {
  const v = dayView(key(new Date())), r = relay(), num = x => (+x).toLocaleString('en-GB');
  const known = typed(v.steps), n = +v.steps, fromGarmin = v.g?.steps !== undefined;
  $('stepsTile').classList.toggle('reached', known && n >= STEP_GOAL);
  $('stepsTotal').textContent = known ? num(n) : '–';
  $('stepsBar').style.width = known ? Math.min(n / STEP_GOAL, 1) * 100 + '%' : '0';
  $('stepsInfo').textContent = (!known ? 'No steps yet today.' : n >= STEP_GOAL ? 'Goal reached.' : num(STEP_GOAL - n) + ' to go.')
    + (syncing ? ' Updating…' : garminError ? ' ' + garminError : !r ? ' Connect Garmin on the 2027 page.' : (known && !fromGarmin ? ' Typed in earlier, not from Garmin.' : '') + (r.at ? ' Last updated ' + garminTime(r.at) + '.' : ''));
  $('stepsSync').hidden = !r;
  $('stepsSync').disabled = syncing;
}

// ---- Fitness counters, worked out from what's logged each day ----
let fitDay = null;                    // the day being edited on Fitness. null means today
const fitKey = () => fitDay || key(new Date());
function totals(isIn) {
  const t = { km: 0, gym: 0 };
  for (const k of new Set([...Object.keys(s.days), ...s.workouts.map(w => w.date)])) if (isIn(k)) { const v = dayView(k); t.km += +v.km || 0; if (v.gym) t.gym++; }
  return t;
}
function setFitDay(k) {
  document.activeElement?.blur();     // save a half-typed distance to the day it belongs to
  fitDay = !k || k >= key(new Date()) ? null : k;
  render();
}
function drawFitness() {
  const now = new Date(), nowKey = key(now), k = fitKey(), v = dayView(k), week = weekDates().map(key);
  for (const [name, isIn] of [['Week', x => week.includes(x)], ['Month', x => x.startsWith(month())], ['Year', x => x.startsWith('2027')]]) {
    const t = totals(isIn);
    $('km' + name).textContent = t.km.toFixed(1);
    $('gym' + name).textContent = t.gym;
  }
  $('totalsNote').textContent = nowKey < '2027' ? 'The 2027 count starts on 1 January.' : '';
  $('totalsNote').hidden = nowKey >= '2027';

  const isToday = k === nowKey, d = toDate(k);
  const when = isToday ? 'today' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  $('gymLabel').textContent = 'Gym ' + when;
  $('kmLabel').textContent = 'Run ' + when;
  $('gym').setAttribute('aria-pressed', !!v.gym);
  const raw = s.days[k] || {};
  $('kmNote').textContent = !raw.g?.km ? '' : !typed(raw.km) ? 'From Garmin' : +raw.km === raw.g.km ? '' : 'Garmin says ' + raw.g.km + ' km. Clear the box to use it.';
  $('gymNote').textContent = v.gym ? (raw.gym ? 'Done' : raw.g?.gym ? 'From Garmin' : 'From your workout log') : isToday ? 'Tap when done' : 'Tap if you went';
  if (document.activeElement !== $('km')) $('km').value = v.km ?? '';
  $('fitDate').max = nowKey;
  if (document.activeElement !== $('fitDate')) $('fitDate').value = k;
  $('nextDay').disabled = isToday;
  $('fitDayNote').className = isToday ? '' : 'past-day';
  $('fitDayNote').textContent = isToday ? 'Pick another day to fill in or fix it below.' : 'You are changing ' + d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + '.';

  const shown = Array.from({ length: 7 }, (_, i) => addDays(d, i - (d.getDay() + 6) % 7));   // the week around the chosen day
  $('week').replaceChildren(...shown.map((x, i) => {
    const xk = key(x), xv = dayView(xk), active = xv.gym || xv.km > 0;
    const b = btn(active ? 'd' : '', 'MTWTFSS'[i], x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + (active ? ', active' : ''), () => setFitDay(xk));
    b.setAttribute('aria-pressed', xk === k);
    b.disabled = xk > nowKey;
    return b;
  }));
}

// ---- Charts ----
// Draws columns you can tap. Each item is { label, name, values, text }. A missing value leaves a gap.
const picked = {};                    // which column is selected in each chart
let seenCharts = '';
function chart(id, items, { every = 1, empty }) {
  const box = $(id), max = Math.max(0, ...items.flatMap(x => x.values.map(v => v || 0)));
  if (!max) { box.replaceChildren(el('p', 'empty', empty)); return; }
  // Round the top of the scale up to a tidy number
  const pow = 10 ** Math.floor(Math.log10(max)), top = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find(n => n * pow >= max) * pow;
  const chosen = items[picked[id] ?? items.length - 1];
  const read = el('div', 'readout', chosen.text + ' ');
  read.append(el('small', '', chosen.name));
  const plot = el('div', 'plot'), bars = el('div', 'bars'), axis = el('div', 'xaxis');
  for (const f of [0, .5, 1]) {
    const line = el('div', 'line'), n = top * f;
    line.style.bottom = f * 100 + '%';
    line.append(el('span', '', n >= 10000 ? n / 1000 + 'k' : n.toLocaleString('en-GB')));
    plot.append(line);
  }
  items.forEach((x, i) => {
    const b = btn('', '', x.name + ': ' + x.text, () => { picked[id] = i; render(); });
    b.setAttribute('aria-pressed', x === chosen);
    b.onpointerenter = e => { if (e.pointerType === 'mouse') { read.firstChild.data = x.text + ' '; read.lastChild.textContent = x.name; } };
    b.onpointerleave = () => { read.firstChild.data = chosen.text + ' '; read.lastChild.textContent = chosen.name; };
    x.values.forEach(v => { const bar = el('i'); bar.style.height = (v > 0 ? Math.max(v / top * 100, 1.5) : 0) + '%'; b.append(bar); });
    bars.append(b);
    axis.append(el('span', '', (items.length - 1 - i) % every ? '' : x.label));
  });
  if (seenCharts !== tab) bars.classList.add('grow-in');   // only animate when you open the tab
  plot.append(bars);
  box.replaceChildren(read, plot, axis);
}

function drawCharts() {
  const now = new Date(), fmt = (d, o) => d.toLocaleDateString('en-GB', o);
  chart('runChart', [-7, -6, -5, -4, -3, -2, -1, 0].map(o => {
    const w = weekDates(o), km = w.reduce((n, d) => n + (+dayView(key(d)).km || 0), 0);
    return { label: fmt(w[0], { day: 'numeric', month: 'numeric' }), name: o ? 'week of ' + fmt(w[0], { day: 'numeric', month: 'short' }) : 'this week', values: [km], text: km.toFixed(1) + ' km' };
  }), { every: 2, empty: 'Log a run above and your weekly distance will appear here.' });

  const days = Array.from({ length: 14 }, (_, i) => addDays(now, i - 13));
  const daily = (field, text) => days.map(d => {
    const v = +dayView(key(d))[field] || 0;
    return { label: fmt(d, { day: 'numeric' }), name: key(d) === key(now) ? 'today' : fmt(d, { weekday: 'short', day: 'numeric', month: 'short' }), values: [v], text: v ? text(v) : 'No entry' };
  });
  chart('stepsChart', daily('steps', v => v.toLocaleString('en-GB') + ' steps'), { every: 2, empty: 'Your steps appear here once Garmin has updated.' });
  const sleep = daily('sleep', v => v + ' h');
  $('sleepChartTile').hidden = !sleep.some(d => d.values[0]);      // only while there's recent sleep from older versions
  chart('sleepChart', sleep, { every: 2, empty: '' });

  seenCharts = tab;
}

// ---- Quarterly goals ----
// Each goal looks like { q: 1, name, type: 'km', target: 100, mode: 'sum', better: 'higher', log: [{ date, value }] }
// mode 'sum' adds up every entry, 'latest' uses the newest one. Times are kept in seconds.
const numText = n => n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
const TYPES = {
  number: { show: numText },
  km: { unit: 'km', show: n => numText(n) + ' km' },
  time: { show: timeText },
  money: { unit: '£', show: n => (n < 0 ? '−£' : '£') + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) },
  percent: { unit: '%', show: n => numText(n) + '%' },
  yesno: { show: n => n ? 'Yes' : 'No' }
};
function timeText(secs) {
  const h = Math.floor(secs / 3600), m = Math.floor(secs % 3600 / 60), sec = secs % 60;
  return [h && h + ' h', m && m + ' min', sec && sec + ' s'].filter(Boolean).join(' ') || '0 min';
}
// The quarter we're in. Before 2027 that's Q1, and afterwards Q4
function thisQuarter() {
  const now = new Date(), y = now.getFullYear();
  return y < 2027 ? 1 : y > 2027 ? 4 : Math.floor(now.getMonth() / 3) + 1;
}
let quarter = null;                   // what's being looked at: 1 to 4, or 'year'. null means the current quarter
const shownQuarter = () => quarter || thisQuarter();
const quarterDays = q => [key(new Date(2027, q * 3 - 3, 1)), key(new Date(2027, q * 3, 0))];

// Works out where a goal stands: the current value, how full the bar is, and a few words
function goalStatus(g) {
  const show = TYPES[g.type].show, none = !g.log.length;
  if (g.type === 'yesno') return { now: none ? 'No' : 'Yes', target: 'Yes', part: none ? 0 : 1, reached: !none, words: none ? 'Not done yet.' : 'Done.' };
  const sum = g.mode === 'sum', lower = g.better === 'lower';
  const value = sum ? Math.round(g.log.reduce((n, x) => n + x.value, 0) * 100) / 100      // rounding avoids 0.1 + 0.2 = 0.30000000000000004
    : none ? null : g.log.reduce((a, b) => b.date >= a.date ? b : a).value;
  const out = { now: value === null ? '–' : show(value), target: show(g.target), part: 0, reached: false };
  if (value === null) return { ...out, words: 'Nothing added yet.' };
  const gap = show(Math.round(Math.abs(g.target - value) * 100) / 100);
  if (sum && lower) {                 // a limit, such as spending: the bar fills as you use it up
    const over = value > g.target, ended = key(new Date()) > quarterDays(g.q)[1];
    return { ...out, over, part: g.target ? value / g.target : over ? 1 : 0, reached: ended && !over && !none,
      words: over ? gap + ' over your target.' : ended ? (none ? 'Nothing added.' : 'Stayed within your target.') : gap + ' left before you go over.' };
  }
  out.reached = lower ? value <= g.target : value >= g.target;
  out.part = out.reached ? 1 : lower ? g.target / value : value / g.target;
  return { ...out, words: out.reached ? 'Target reached.' : gap + (lower ? ' above your target.' : ' to go.') };
}

// The year: goals with the same name and settings in different quarters are joined into one
const goalKey = g => [g.name.trim().toLowerCase(), g.type, g.mode, g.better].join('|');
function yearGoals() {
  const groups = new Map();
  for (const g of [...s.quarterGoals].sort((a, b) => a.q - b.q)) {
    const k = g.type === 'yesno' ? g.name.trim().toLowerCase() + '|yesno' : goalKey(g);
    groups.has(k) ? groups.get(k).push(g) : groups.set(k, [g]);
  }
  return [...groups.values()].map(list => {
    const last = list.at(-1), log = list.flatMap(g => g.log), joined = { ...last, q: 4, log, from: [...new Set(list.map(g => 'Q' + g.q))].join(', ') };
    // Yes/no in several quarters becomes a count, such as 2 / 4
    if (last.type === 'yesno') return list.length === 1 ? joined : { ...joined, type: 'number', mode: 'sum', better: 'higher', target: list.length };
    // Adding up: the quarters' targets are added too. Latest value: the last quarter's target is the one to reach
    return last.mode === 'sum' ? { ...joined, target: Math.round(list.reduce((n, g) => n + g.target, 0) * 100) / 100 } : joined;
  });
}
const shownGoals = () => shownQuarter() === 'year' ? yearGoals() : s.quarterGoals.filter(g => g.q === shownQuarter());
function goalHeadline() {
  const goals = shownGoals(), q = shownQuarter();
  return goals.length ? goals.filter(g => goalStatus(g).reached).length + ' of ' + goals.length + (q === 'year' ? ' yearly' : ' Q' + q) + (goals.length === 1 ? ' goal' : ' goals') + ' reached.' : 'Set your first ' + (q === 'year' ? '' : 'Q' + q + ' ') + 'goal.';
}

function goalCard(g) {
  const st = goalStatus(g), li = el('li', 'qgoal' + (st.reached ? ' reached' : '') + (st.over ? ' over' : '')), head = el('div', 'name');
  head.append(el('span', '', g.name));
  if (!g.from) head.append(btn('add', 'Edit', 'Edit goal: ' + g.name, () => openGoal(g)));
  const figures = el('div', 'figures', st.now), track = el('div', 'track'), bar = el('i'), pc = Math.floor(Math.max(0, Math.min(st.part, 1)) * 100);
  figures.append(el('small', '', ' / ' + st.target));
  bar.style.width = pc + '%';
  track.append(bar);
  for (const [k, v] of Object.entries({ role: 'progressbar', 'aria-label': g.name, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pc, 'aria-valuetext': st.now + ' of ' + st.target })) track.setAttribute(k, v);
  const how = g.from ? ' From ' + g.from + '.' : g.type === 'yesno' ? '' : (g.mode === 'sum' ? ' Adds up' : ' Latest value') + ', ' + g.better + ' is better.';
  li.append(head, figures, track, el('p', '', (st.reached ? '✓ ' : '') + st.words + how));
  if (g.from) return li;              // the year is worked out for you, so there's nothing to type
  const row = el('div', 'row');
  if (g.type === 'yesno') row.append(btn('grow', g.log.length ? 'Mark as not done' : 'Mark as done', '', () => { g.log = g.log.length ? [] : [{ date: key(new Date()), value: 1 }]; change(); }));
  else row.append(btn('grow', 'Add progress', 'Add progress: ' + g.name, () => openProgress(g)));
  li.append(row);
  return li;
}
function drawQuarter() {
  const q = shownQuarter(), year = q === 'year', goals = shownGoals(), month = n => new Date(2027, n, 1).toLocaleDateString('en-GB', { month: 'long' });
  $('quarters').replaceChildren(...[1, 2, 3, 4, 'year'].map(n => {
    const b = btn('', n === 'year' ? 'Year' : 'Q' + n, '', () => { quarter = n; render(); }), on = n === thisQuarter() && new Date().getFullYear() === 2027;
    if (on) b.append(el('small', '', 'Now'));
    b.setAttribute('aria-pressed', n === q);
    return b;
  }));
  $('quarterDates').textContent = year ? 'All of 2027' : month(q * 3 - 3) + ' to ' + month(q * 3 - 1);
  $('quarterCount').textContent = goals.length ? goals.filter(g => goalStatus(g).reached).length + ' of ' + goals.length + ' reached' : '';
  $('yearNote').hidden = !year;
  $('quarterGoals').replaceChildren(...(goals.length ? goals.map(goalCard) : [el('li', 'empty', year ? 'No goals yet.' : 'No goals for Q' + q + ' yet.')]));
}

// Boxes for typing an amount: hours, minutes and seconds for a time, otherwise one box with its unit
function amountBoxes(box, type, label, value) {
  const input = (name, unit, v) => {
    const wrap = el('span', 'amount'), i = el('input');
    Object.assign(i, { type: 'number', step: type === 'time' ? 1 : .01, value: v ?? '', placeholder: '0' });
    i.setAttribute('aria-label', name);
    if (type === 'time') i.min = 0;
    if (type === 'time') i.inputMode = 'numeric'; else if (type !== 'number' && type !== 'money') i.inputMode = 'decimal';   // those two keep the minus key
    wrap.append(i);
    if (unit) unit === '£' ? wrap.prepend(el('small', '', unit)) : wrap.append(el('small', '', unit));
    return wrap;
  };
  const has = value !== undefined && value !== null;
  box.replaceChildren(...(type === 'time'
    ? [['hours', 'h', has && Math.floor(value / 3600)], ['minutes', 'min', has && Math.floor(value % 3600 / 60)], ['seconds', 'sec', has && value % 60]].map(([n, u, v]) => input(label + ', ' + n, u, v || ''))
    : [input(label, TYPES[type].unit, value)]));
}
function readAmount(box, type) {      // null when nothing was typed
  const v = [...box.querySelectorAll('input')].map(i => i.value);
  if (v.every(x => x === '')) return null;
  return type === 'time' ? v[0] * 3600 + v[1] * 60 + +v[2] : Math.round(v[0] * 100) / 100;
}

// The pop-up for adding or editing a goal
let goal = null;                      // the goal being edited, or null when adding
const goalField = name => $('goalForm').elements[name];
function showGoalForm(value) {
  const type = $('goalType').value, simple = type === 'yesno';
  for (const id of ['targetBox', 'modeBox', 'betterBox', 'goalHint']) $(id).hidden = simple;
  if (simple) $('goalTarget').replaceChildren(); else amountBoxes($('goalTarget'), type, 'Target', value);
  $('goalProblem').textContent = '';
  goalHint();
}
function goalHint() {
  const sum = goalField('mode').value === 'sum', lower = goalField('better').value === 'lower';
  $('goalHint').textContent = sum ? (lower ? 'Entries are added together, and the target is a limit to stay under, like spending.' : 'Entries are added together, like km run.')
    : lower ? 'Only your newest entry counts, and you’re aiming down to the target, like a 5k time.' : 'Only your newest entry counts, and you’re aiming up to the target, like savings in the bank.';
}
function openGoal(g) {
  goal = g || null;
  $('goalHead').textContent = g ? 'Edit goal' : 'Add a goal';
  $('goalName').value = g?.name || '';
  $('goalQuarter').value = g?.q || (shownQuarter() === 'year' ? 'all' : shownQuarter());
  quarterHint();
  $('goalType').value = g?.type || 'number';
  goalField('mode').value = g?.mode || 'sum';
  goalField('better').value = g?.better || 'higher';
  $('goalType').disabled = !!g?.log.length;      // km entries can't become pounds
  $('typeLocked').hidden = !g?.log.length;
  $('typeLocked').textContent = g?.type === 'yesno' ? 'To change the type, mark the goal as not done first.' : 'To change the type, delete the goal’s entries first.';
  $('goalDelete').hidden = !g;
  showGoalForm(g?.target);
  $('goalSheet').showModal();
}
function quarterHint() {
  $('quarterHint').textContent = $('goalQuarter').value === 'all' ? 'Each quarter gets its own copy with this target. Quarters that already have this goal are left alone.' : '';
}
$('goalQuarter').onchange = quarterHint;
$('addGoal').onclick = () => openGoal();
$('goalType').onchange = () => showGoalForm();
$('modeBox').onchange = $('betterBox').onchange = goalHint;
$('goalCancel').onclick = () => $('goalSheet').close();
$('goalDelete').onclick = () => {
  if (!confirm('Delete "' + goal.name + '" and its progress?')) return;
  drop(s.quarterGoals, goal);
  $('goalSheet').close();
  change();
};
$('goalForm').onsubmit = e => {
  e.preventDefault();
  const name = $('goalName').value.trim(), type = $('goalType').value, better = goalField('better').value;
  const target = type === 'yesno' ? 1 : readAmount($('goalTarget'), type);
  const problem = !name ? 'Give the goal a name.' : target === null ? 'Enter a target.'
    : target < 0 || (target === 0 && better === 'higher') ? 'The target needs to be more than 0.' : '';
  $('goalProblem').textContent = problem;
  if (problem) return;
  const all = $('goalQuarter').value === 'all', fields = { name, type, target, mode: goalField('mode').value, better };
  if (goal) { Object.assign(goal, fields, all ? {} : { q: +$('goalQuarter').value }); keep(s.quarterGoals, goal); }
  const missing = [1, 2, 3, 4].filter(q => !s.quarterGoals.some(g => g.q === q && goalKey(g) === goalKey(fields)));
  if (all && !goal && !missing.length) { $('goalProblem').textContent = 'Every quarter already has this goal.'; return; }
  for (const q of all ? missing : goal ? [] : [+$('goalQuarter').value]) s.quarterGoals.push({ q, ...fields, log: [] });
  if (!all) quarter = +$('goalQuarter').value;      // show the quarter it was saved in
  $('goalSheet').close();
  change();
};

// The pop-up for adding progress, with past entries underneath
function openProgress(g) {
  goal = g;
  const sum = g.mode === 'sum';
  $('progressHead').textContent = g.name;
  $('progressLabel').textContent = sum ? 'Amount to add' : 'Latest value';
  amountBoxes($('progressAmount'), g.type, $('progressLabel').textContent);
  $('progressDate').value = $('progressDate').max = key(new Date());
  $('progressProblem').textContent = '';
  progressHint(); drawEntries();
  $('progressSheet').showModal();
}
function progressHint() {
  const d = $('progressDate').value, [from, to] = quarterDays(goal.q);
  $('progressHint').textContent = d && (d < from || d > to) ? 'This date is outside Q' + goal.q + ', but the entry will still count.' : '';
}
function drawEntries() {
  const list = [...goal.log].sort((a, b) => a.date.localeCompare(b.date)).reverse();
  $('entriesHead').hidden = !list.length;
  $('entries').replaceChildren(...list.map(x => {
    const day = toDate(x.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), li = el('li');
    li.append(el('span', 'text', TYPES[goal.type].show(x.value)), el('small', '', day), btn('del', '×', 'Delete entry: ' + TYPES[goal.type].show(x.value) + ', ' + day, () => {
      if (!confirm('Delete this entry?')) return;
      drop(goal.log, x);
      drawEntries(); change();
    }));
    return li;
  }));
}
$('progressDate').onchange = progressHint;
$('progressCancel').onclick = () => $('progressSheet').close();
$('progressForm').onsubmit = e => {
  e.preventDefault();
  const value = readAmount($('progressAmount'), goal.type), date = $('progressDate').value;
  const problem = value === null ? 'Enter an amount.' : !date ? 'Choose a date.' : date > key(new Date()) ? 'That date hasn’t happened yet.' : '';
  $('progressProblem').textContent = problem;
  if (problem) return;
  goal.log.push({ date, value }); keep(s.quarterGoals, goal);
  $('progressSheet').close();
  change();
};
// Is a goal from a backup file complete and safe to load?
const goodGoal = g => [1, 2, 3, 4].includes(g.q) && typeof g.name === 'string' && Object.hasOwn(TYPES, g.type) && Number.isFinite(g.target) && g.target >= 0
  && ['sum', 'latest'].includes(g.mode) && ['higher', 'lower'].includes(g.better)
  && Array.isArray(g.log) && g.log.every(x => x && /^\d{4}-\d\d-\d\d$/.test(x.date) && Number.isFinite(x.value));

// ---- Profit from the Google Sheet "Watches", tab "Summary 2027" ----
// Read-only. One row per month: Jan 2027 | Spent | Sales | Cash profit
const TAB = 'Summary 2027', PROFIT = 'cash profit';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SAVED = 'planner2027-sheet';    // the last figures read, kept on this device and left out of backups
let sheetError = '', reading = false, token = null;       // token: Google's 1-hour pass, never saved
const appAddress = () => location.origin + location.pathname.replace(/index\.html$/, '');
const cash = n => (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thisSheetMonth = () => MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear();
const tidy = x => String(x ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
function savedFigures() {
  try { const f = JSON.parse(localStorage.getItem(SAVED)); return f && f.id === s.sheet?.id ? f : null; } catch (e) { return null; }
}

// Turns a cell into a number, or null if it isn't one. An empty cell is never treated as 0.
function toNumber(x) {
  if (typeof x === 'number') return x;
  const t = String(x ?? '').replace(/[£$€,\s]/g, ''), m = t.match(/^(\()?([-−]?)(\d+(?:\.\d+)?|\.\d+)(\))?$/);
  return m && !!m[1] === !!m[4] ? (m[1] || m[2] ? -m[3] : +m[3]) : null;
}
// Finds the "Cash profit" column and the month rows, wherever they start
function findFigures(rows) {
  const top = rows.findIndex(r => r.some(x => tidy(x) === PROFIT));
  if (top < 0) throw new Error('There’s no “Cash profit” heading in the “' + TAB + '” tab.');
  const heads = rows[top].map(tidy), col = heads.indexOf(PROFIT), months = {};
  if (heads.lastIndexOf(PROFIT) !== col) throw new Error('There’s more than one “Cash profit” heading, so I can’t tell which to use.');
  for (const row of rows.slice(top + 1)) {
    const name = row.slice(0, col).map(tidy).map(x => MONTHS.find(m => x === (m + ' 2027').toLowerCase())).find(Boolean);
    if (!name) continue;
    if (name in months) throw new Error('“' + name + ' 2027” appears twice, so I can’t tell which to use.');
    const cell = row[col];
    if (typeof cell === 'string' && cell.trim() && toNumber(cell) === null) months[name] = 'bad';
    else months[name] = toNumber(cell);
  }
  if (!Object.keys(months).length) throw new Error('I couldn’t find any months written like “Jan 2027”.');
  // Spent and Sales, from the same row of headings. If one isn't there, the chart says so and shows the rest
  const other = word => {
    let at = heads.flatMap((h, i) => h === word ? [i] : []);
    if (!at.length) at = heads.flatMap((h, i) => h.includes(word) && !h.includes('profit') ? [i] : []);
    if (at.length !== 1) return null;
    const out = {};
    for (const row of rows.slice(top + 1)) {
      const name = row.slice(0, col).map(tidy).map(x => MONTHS.find(m => x === (m + ' 2027').toLowerCase())).find(Boolean), cell = row[at[0]];
      if (name) out[name] = typeof cell === 'string' && cell.trim() && toNumber(cell) === null ? 'bad' : toNumber(cell);
    }
    return out;
  };
  return { months, spent: other('spent'), sales: other('sales') };
}

async function askGoogle(path) {
  let r;
  try { r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(s.sheet.id) + path, { headers: { Authorization: 'Bearer ' + token.value }, cache: 'no-store', credentials: 'omit' }); }
  catch (e) { throw new Error('No connection to Google. Check you’re online.'); }
  if (r.ok) return r.json();
  const why = JSON.stringify(await r.json().catch(() => ''));
  if (r.status === 401) { token = null; throw new Error('Your Google sign-in has run out. Tap “Sign in and update”.'); }
  throw new Error(/SERVICE_DISABLED|has not been used|is disabled/.test(why) ? 'The Google Sheets API isn’t switched on in your Google project.'
    : r.status === 403 ? 'This Google account isn’t allowed to open the sheet.'
    : r.status === 404 ? 'No sheet was found at the link you saved.'
    : r.status === 429 ? 'Google is busy. Try again in a minute.'
    : /not supported for this document/.test(why) ? 'This is an Excel file. Open it in Google Sheets and choose File, Save as Google Sheets.'
    : 'Google returned an error (' + r.status + ').');
}
async function readSheet() {
  if (reading) return;
  reading = true; sheetError = ''; render();
  try {
    const info = await askGoogle('?fields=sheets.properties.title');
    const tabName = (info.sheets || []).map(x => x.properties.title).find(x => tidy(x) === tidy(TAB));
    if (!tabName) throw new Error('This sheet has no tab called “' + TAB + '”.');
    const range = encodeURIComponent("'" + tabName.replace(/'/g, "''") + "'");
    const got = await askGoogle('/values/' + range + '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING');
    const figures = { id: s.sheet.id, at: Date.now(), ...findFigures(got.values || []) };
    try { localStorage.setItem(SAVED, JSON.stringify(figures)); } catch (e) { throw new Error('This device couldn’t save the figures.'); }
  } catch (e) { sheetError = e.message; }
  reading = false; render();
}

// What to show: { value } for a real figure, otherwise { words } saying why there isn't one
function sheetView() {
  const now = new Date(), name = thisSheetMonth(), f = savedFigures();
  if (!s.sheet) return { words: 'Sheet not connected', note: 'Tap “Set up” to connect “Watches”.' };
  if (reading) return { words: 'Reading your sheet…', note: '' };
  const v = f && now.getFullYear() === 2027 ? f.months[MONTHS[now.getMonth()]] : undefined;
  const when = f && 'Read from Watches on ' + new Date(f.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.';
  if (sheetError) return { words: 'Couldn’t read your sheet', note: sheetError + (typeof v === 'number' ? '\nLast figure for ' + name + ': ' + cash(v) + '. ' + when : '') };
  if (!f) return { words: 'Not read yet', note: 'Sign in with Google to read it.' };
  if (now.getFullYear() < 2027) return { words: 'Starts in January', note: 'Your sheet is connected: ' + plural(Object.keys(f.months).length, 'month') + ' found. ' + when };
  if (v === undefined) return { words: 'No row for ' + name, note: when };
  if (v === 'bad') return { words: 'Couldn’t read ' + name, note: 'Its “Cash profit” cell isn’t a number. ' + when };
  if (v === null) return { words: 'Nothing entered yet', note: 'The “Cash profit” cell for ' + name + ' is empty. ' + when };
  const total = Object.values(f.months).reduce((a, x) => a + (typeof x === 'number' ? x : 0), 0), bad = Object.values(f.months).includes('bad');
  return { value: v, note: 'Total for 2027: ' + (bad ? 'one or more months couldn’t be read' : cash(total)) + '\n' + when };
}
function sheetHeadline() {
  const v = sheetView().value;
  return v === undefined ? (sheetError ? 'Sheet couldn’t be read.' : 'No profit figure yet.') : v === 0 ? 'Even so far.' : (v > 0 ? 'Up ' : 'Down ') + cash(Math.abs(v)) + ' so far.';
}
function drawSheet() {
  const v = sheetView();
  $('profit').className = 'big' + (v.value === undefined ? ' words' : '');
  $('profit').textContent = v.value === undefined ? v.words : cash(v.value);
  $('year').textContent = v.note;
  $('sheetGo').hidden = !s.sheet;
  $('sheetGo').disabled = reading;
  $('sheetGo').textContent = hasPass() ? 'Update' : 'Sign in and update';
  $('sheetSetup').textContent = s.sheet ? 'Settings' : 'Set up';
}

// Spent, sales and profit for each month of 2027, side by side. Losses go below the line
const MONEY = [['spent', 'Spent'], ['sales', 'Sales'], ['months', 'Profit']];
let moneyAt = null;                   // the month being read, 0 to 11
function drawMoney() {
  const f = s.sheet && savedFigures(), box = $('moneyChart'), say = text => { box.replaceChildren(el('p', 'empty', text)); $('moneyMore').hidden = true; };
  if (!s.sheet) return say('Connect your sheet and your spending, sales and profit will appear here.');
  if (!f) return say('Sign in to read your sheet and the chart will appear here.');
  if (f.spent === undefined) return say('Tap “' + $('sheetGo').textContent + '” once to read Spent and Sales too.');
  const value = (k, i) => f[k]?.[MONTHS[i]], isNum = v => typeof v === 'number', all = MONEY.flatMap(([k]) => MONTHS.map((_, i) => value(k, i))).filter(isNum);
  if (!all.some(Boolean)) return say('No figures in your sheet for 2027 yet.');
  const text = v => v === 'bad' ? 'couldn’t be read' : isNum(v) ? cash(v) : '–';
  let lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const rough = (hi - lo) / 4, pow = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].find(n => n * pow >= rough) * pow;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const up = v => (v - lo) / (hi - lo) * 100, now = new Date(), thisOne = now.getFullYear() === 2027 ? now.getMonth() : 11;
  const has = i => MONEY.some(([k]) => isNum(value(k, i)) && value(k, i) !== 0), latest = MONTHS.map((_, i) => i).filter(i => i <= thisOne && has(i)).at(-1);
  const at = moneyAt ?? latest ?? thisOne;

  const read = el('div', 'money-read'), head = el('b', '', MONTHS[at] + ' 2027');
  read.append(head, ...MONEY.map(([k, name]) => { const d = el('span', k); d.append(el('small', '', name), el('strong', '', text(value(k, at)))); return d; }));
  const plot = el('div', 'plot'), bars = el('div', 'bars money'), axis = el('div', 'xaxis');
  for (let v = lo; v <= hi + step / 1e3; v += step) {
    const line = el('div', 'line' + (Math.abs(v) < step / 1e3 ? ' zero' : '')), n = Math.round(v * 100) / 100;
    line.style.bottom = up(v) + '%'; line.append(el('span', '', Math.abs(n) >= 1000 ? numText(n / 1000) + 'k' : numText(n))); plot.append(line);
  }
  MONTHS.forEach((m, i) => {
    const b = btn('', '', m + ' 2027: ' + MONEY.map(([k, name]) => name + ' ' + text(value(k, i))).join(', '), () => { moneyAt = i; drawMoney(); });
    b.setAttribute('aria-pressed', i === at);
    for (const [k] of MONEY) {
      const v = value(k, i), slot = el('span'), bar = el('i', k);
      if (isNum(v) && v) { bar.style.bottom = up(Math.min(v, 0)) + '%'; bar.style.height = Math.max(Math.abs(v) / (hi - lo) * 100, 1) + '%'; if (v < 0) bar.classList.add('loss'); slot.append(bar); }
      b.append(slot);
    }
    bars.append(b); axis.append(el('span', '', m[0]));
  });
  plot.append(bars);
  const missing = MONEY.filter(([k]) => !f[k]).map(([, n]) => '“' + n + '”');
  box.replaceChildren(read, plot, axis, ...(missing.length ? [el('p', '', 'I couldn’t find one clear ' + missing.join(' or ') + ' heading next to “Cash profit”.')] : []));

  $('moneyMore').hidden = false;
  const row = (name, cells) => { const tr = el('tr'), th = el('th', '', name); th.scope = 'row'; tr.append(th, ...cells.map(c => el('td', '', c))); return tr; };
  $('moneyTable').tBodies[0].replaceChildren(...MONTHS.map((m, i) => i).filter(i => MONEY.some(([k]) => isNum(value(k, i)) || value(k, i) === 'bad')).map(i => row(MONTHS[i], MONEY.map(([k]) => text(value(k, i))))));
  $('moneyTable').tFoot.replaceChildren(row('Total', MONEY.map(([k]) => !f[k] ? '–' : Object.values(f[k]).includes('bad') ? 'Unclear' : cash(Object.values(f[k]).reduce((a, v) => a + (isNum(v) ? v : 0), 0)))));
}

// Signing in: leave for Google's own page, then come back with a 1-hour, read-only pass
const hasPass = () => !!token && token.until > Date.now();
function signIn() {
  if (!isSecureContext) { sheetError = 'Google sign-in only works at your https address, not this test address.'; return render(); }
  if (!navigator.onLine) { sheetError = 'You’re offline.'; return render(); }
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
  localStorage.setItem('planner-signin', state);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: s.sheet.client, redirect_uri: appAddress(), response_type: 'token', scope: SCOPE, state }));
}
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
// Coming back from Google: take the pass out of the address bar straight away
function backFromGoogle() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('access_token') && !p.has('error')) return false;
  if (backForSync(p)) return false;      // that was for syncing, not for the sheet
  history.replaceState(null, '', '#money');
  let expected = null;
  try { expected = localStorage.getItem('planner-signin'); localStorage.removeItem('planner-signin'); } catch (e) {}
  if (!expected || p.get('state') !== expected) sheetError = 'That sign-in didn’t start here, so it was ignored. Please try again.';
  else if (p.has('error')) sheetError = p.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed (' + p.get('error') + ').';
  else if (!(p.get('scope') || '').split(' ').includes(SCOPE)) sheetError = 'Permission to view your sheets wasn’t ticked. Sign in again and tick it.';
  else token = { value: p.get('access_token'), until: Date.now() + (+p.get('expires_in') || 3600) * 1000 - 60000 };
  return true;
}
const signedIn = backFromGoogle();

// ---- Garmin steps, runs and gym visits, through your private relay ----
const RELAY = 'planner2027-garmin';   // the relay's address and password: this device only, never in backups
let syncing = false, garminError = '', garminTried = 0;
// Today: "14:32". Any other day: "5 Jan, 14:32"
const garminTime = t => new Date(t).toLocaleString('en-GB', { ...(key(new Date(t)) === key(new Date()) ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' });
function relay() { try { return JSON.parse(localStorage.getItem(RELAY)); } catch (e) { return null; } }
const GARMIN_WORDS = {
  password: 'The relay didn’t accept the password. Check it matches RELAY_PASSWORD in Cloudflare.',
  no_password: 'The relay has no password yet, or it’s under 20 characters. Add RELAY_PASSWORD in Cloudflare.',
  no_key: 'The relay works and can reach Garmin. Next, add your GARMIN_KEY in Cloudflare.',
  blocked: 'Garmin is refusing requests from Cloudflare.',
  garmin_key: 'Garmin didn’t accept the key. It may have expired or been deleted.',
  busy: 'Garmin is busy. Try again in a few minutes.',
  dates: 'The relay didn’t understand the dates.',
  garmin: 'Garmin returned an error. Try again later.'
};
// Garmin said "too many requests": leave it alone for 15 minutes, then 30, then an hour. A wrong key or password won't fix itself either
function holdGarmin(r, code) {
  const tries = (r.tries || 0) + 1, minutes = code === 'busy' ? Math.min(60, 15 * 2 ** (tries - 1)) : ['blocked', 'garmin_key', 'password'].includes(code) ? 60 : 0;
  localStorage.setItem(RELAY, JSON.stringify({ ...r, tries: code === 'busy' ? tries : 0, wait: minutes ? Date.now() + minutes * 6e4 : 0 }));
}
async function syncGarmin() {
  const r = relay();
  if (!r || syncing) return;
  syncing = true; garminError = ''; garminTried = Date.now(); drawGarmin(); drawSteps();
  let code = '';
  const same = () => { const x = relay(); return x?.url === r.url && x.pass === r.pass; };      // false if you changed the settings meanwhile
  try {
    const now = new Date(), nowKey = key(now), found = {};
    // The first time, go back 60 days. Then once a day look back 4 weeks, for days your watch sent late. Otherwise just 3 days
    const first = !r.last ? addDays(now, -60) : r.last === nowKey ? addDays(now, -3) : new Date(Math.min(addDays(toDate(r.last), -3), addDays(now, -27)));
    for (let d = first; key(d) <= nowKey; d = addDays(d, 100)) {
      const end = key(addDays(d, 99)) < nowKey ? key(addDays(d, 99)) : nowKey;
      let res, body; const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);      // a stuck request mustn't block later ones
      try { res = await fetch(r.url + '/?from=' + key(d) + '&to=' + end, { headers: { Authorization: 'Bearer ' + r.pass }, cache: 'no-store', credentials: 'omit', signal: stop.signal }); }
      catch (e) { clearTimeout(timer); throw new Error(navigator.onLine ? 'Couldn’t reach the relay. Check your internet, then its address.' : 'You’re offline.'); }
      try { body = await res.json(); } catch (e) { throw new Error(stop.signal.aborted ? 'The relay took too long to answer.' : 'That address isn’t your relay.'); } finally { clearTimeout(timer); }
      if (!res.ok) code = body.error;
      if (!res.ok) throw new Error(GARMIN_WORDS[body.error] || 'The relay returned an error (' + res.status + ').');
      if (!body.days || typeof body.days !== 'object') throw new Error('That address isn’t your relay.');
      Object.assign(found, body.days);
    }
    if (!same()) throw new Error('');
    // Only now change anything, and never wipe days because of an empty answer
    if (Object.keys(found).length) for (let d = first; key(d) <= nowKey; d = addDays(d, 1)) {
      const k = key(d), x = found[k], g = {};
      if (x?.steps > 0) g.steps = +x.steps;
      if (x?.km > 0) g.km = +x.km;
      if (x?.gym === true) g.gym = true;
      if (Object.keys(g).length) (s.days[k] ||= {}).g = g; else if (s.days[k]) delete s.days[k].g;
    }
    localStorage.setItem(RELAY, JSON.stringify({ url: r.url, pass: r.pass, last: nowKey, at: Date.now() }));
    save();
  } catch (e) {
    if (same()) {
      garminError = e.message;
      holdGarmin(r, code);
    }
  }
  syncing = false; renderSoon();
  if (relay() && !same()) syncGarmin();
}
function drawGarmin() {
  const r = relay(), when = r?.at && 'Last updated ' + garminTime(r.at) + '.', later = r?.wait > Date.now() ? ' Next automatic try at ' + garminTime(r.wait) + '.' : '';
  $('garminNote').textContent = !r ? 'Not connected, so there are no steps. Runs and gym visits are the ones you enter.'
    : syncing ? 'Updating…' : garminError ? garminError + (when ? ' ' + when : '') + later
    : when ? when + (later || ' Refreshes when you open the planner, then every 5 minutes.') + ' A run you type yourself wins. Clear its box to go back to Garmin’s figure.' : 'Not updated yet.';
  $('garminGo').hidden = !r;
  $('garminGo').disabled = syncing;
  $('garminSetup').textContent = r ? 'Settings' : 'Set up';
  drawConnections();
}
// Refreshes by itself when you open or come back to the app (unless it did so in the last minute), and about every 5 minutes while it's on screen.
// Garmin publishes no limit but may slow or refuse requests, so this stays gentle: each refresh is two small requests
const GARMIN_BACK = 6e4, GARMIN_EVERY = 29e4;
function autoGarmin(gap = GARMIN_BACK) {
  const r = relay(), now = Date.now();
  if (!r?.at || syncing || document.hidden || !navigator.onLine || r.wait > now && r.wait < now + 36e5 + 6e4) return;
  if (Math.abs(now - Math.max(r.at, garminTried)) >= gap) syncGarmin();
}

// ---- Weather, from Open-Meteo ----
// Met Office figures come first. ECMWF is only used where the Met Office model has a gap
const WEATHER = 'planner2027-weather';   // your town and its last forecast: this device only, never in backups
const MODELS = ['ukmo_seamless', 'ecmwf_ifs025'];
const SKY = {
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4',
  moon: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z',
  sunCloud: 'M8 3.5v1.3M3.3 8.2h1.3M4.7 4.9l.9.9M11.3 4.9l-.9.9M5.9 10.3A2.9 2.9 0 1 1 10.8 7.8M9 19.5h8.5a3.1 3.1 0 0 0 .4-6.2A4.8 4.8 0 0 0 9 12.5a3.5 3.5 0 0 0 0 7z',
  moonCloud: 'M11.5 8.3A4.5 4.5 0 0 1 7.5 3a4.5 4.5 0 0 0-2.2 7.8M9 19.5h8.5a3.1 3.1 0 0 0 .4-6.2A4.8 4.8 0 0 0 9 12.5a3.5 3.5 0 0 0 0 7z',
  cloud: 'M7 17.5h10a3.6 3.6 0 0 0 .5-7.2A5.5 5.5 0 0 0 7 9.6a4 4 0 0 0 0 7.9z'
};
const HIGH = 'M7 14h10a3.6 3.6 0 0 0 .5-7.2A5.5 5.5 0 0 0 7 6.1a4 4 0 0 0 0 7.9z';     // a cloud with room underneath
SKY.fog = HIGH + 'M5 17.5h13M8 20.5h9';
SKY.drizzle = HIGH + 'M9 17v1.5M15 17v1.5M12 19.5V21';
SKY.rain = HIGH + 'M8.5 17l-1.2 3.5M12.8 17l-1.2 3.5M17 17l-1.2 3.5';
SKY.snow = HIGH + 'M8 17.5h.01M12 20.5h.01M16 17.5h.01M8.5 21h.01M15.5 21h.01';
SKY.storm = HIGH + 'M12.5 12.5l-2.5 4h3.5l-2 4.5';
// The weather codes listed in Open-Meteo's documentation
const CODES = { 0: ['Clear', 'sun'], 1: ['Mostly clear', 'sun'], 2: ['Partly cloudy', 'sunCloud'], 3: ['Cloudy', 'cloud'], 45: ['Fog', 'fog'], 48: ['Freezing fog', 'fog'],
  51: ['Light drizzle', 'drizzle'], 53: ['Drizzle', 'drizzle'], 55: ['Heavy drizzle', 'drizzle'], 56: ['Freezing drizzle', 'drizzle'], 57: ['Freezing drizzle', 'drizzle'],
  61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'], 66: ['Freezing rain', 'rain'], 67: ['Freezing rain', 'rain'],
  71: ['Light snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'snow'], 77: ['Snow grains', 'snow'], 80: ['Light showers', 'rain'], 81: ['Showers', 'rain'], 82: ['Heavy showers', 'rain'],
  85: ['Snow showers', 'snow'], 86: ['Heavy snow showers', 'snow'], 95: ['Thunderstorm', 'storm'], 96: ['Thunder and hail', 'storm'], 99: ['Thunder and hail', 'storm'] };
function skyIcon(code, day = true) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  let [words, name] = CODES[code] || ['Unknown', 'cloud'];
  if (!day) name = { sun: 'moon', sunCloud: 'moonCloud' }[name] || name;
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'sky'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', words);
  path.setAttribute('d', SKY[name]);
  svg.append(path);
  return svg;
}
let loadingWeather = false, weatherError = '';
function weather() { try { return JSON.parse(localStorage.getItem(WEATHER)); } catch (e) { return null; } }
function storeWeather(w) { try { localStorage.setItem(WEATHER, JSON.stringify(w)); return true; } catch (e) { return false; } }

async function askService(url, who = 'Open-Meteo') {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    let res, body;
    try { res = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal }); body = await res.json(); }
    catch (e) { throw new Error(!navigator.onLine ? 'You’re offline.' : stop.signal.aborted ? who + ' took too long to answer.' : res ? who + ' sent an answer the planner couldn’t read.' : 'Couldn’t reach ' + who + '.'); }
    if (res.status === 429) throw new Error(who + ' is busy, or its free limit is used up.');
    if (!res.ok || body.error) throw new Error(who + ' returned an error (' + res.status + ').');
    return body;
  } finally { clearTimeout(timer); }
}
// Turns the answer into simple rows. "fill" marks a row where ECMWF had to fill a gap
function readForecast(d) {
  const rows = (block, fields) => block.time.map((time, i) => {
    const row = { time };
    for (const [name, field] of Object.entries(fields)) {
      const [met, other] = MODELS.map(m => block[field + '_' + m]?.[i] ?? null);
      row[name] = met ?? other;
      if (met === null && other !== null) row.fill = true;
    }
    return row;
  });
  const hours = rows(d.hourly, { temp: 'temperature_2m', rain: 'precipitation_probability', code: 'weather_code', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', from: 'wind_direction_10m', day: 'is_day' });
  const days = rows(d.daily, { code: 'weather_code', max: 'temperature_2m_max', min: 'temperature_2m_min', rain: 'precipitation_probability_max', wind: 'wind_speed_10m_max', gust: 'wind_gusts_10m_max', from: 'wind_direction_10m_dominant' });
  const c = d.current, now = { time: c.time, temp: c.temperature_2m, feels: c.apparent_temperature, code: c.weather_code, wind: c.wind_speed_10m, gust: c.wind_gusts_10m, from: c.wind_direction_10m, day: c.is_day };
  if (!Number.isFinite(now.temp) || hours.length < 24 || days.length < 7 || !hours.some(h => h.temp !== null)) throw new Error('incomplete');
  // Open-Meteo gives rain for the hour before each time. Move it, so 10:00 means 10:00 to 11:00
  return { offset: d.utc_offset_seconds, now, days, hours: hours.slice(0, -1).map((h, i) => ({ ...h, rain: hours[i + 1].rain, code: hours[i + 1].code })) };
}
async function loadWeather() {
  const w = weather();
  if (!w?.place || loadingWeather) return;
  loadingWeather = true; weatherError = ''; drawWeather();
  const same = () => { const p = weather()?.place; return p && p.lat === w.place.lat && p.lon === w.place.lon; };     // you may pick another town meanwhile
  try {
    const now = 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day';
    const d = await askService('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
      latitude: w.place.lat, longitude: w.place.lon, timezone: 'auto', wind_speed_unit: 'mph', forecast_days: 7, forecast_hours: 49, models: MODELS.join(), current: now,
      hourly: 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant' }));
    let data;
    try { data = readForecast(d); } catch (e) { throw new Error('Open-Meteo’s forecast was incomplete.'); }
    if (same()) storeWeather({ place: w.place, at: Date.now(), data });
  } catch (e) { if (same()) weatherError = e.message; }
  weatherTried = Date.now();
  loadingWeather = false; drawWeather();
  if (!same()) loadWeather();
}
let weatherTried = 0;
// Updates by itself when the app is open, at most every 30 minutes
function autoWeather() {
  const w = weather();
  if (w?.place && Date.now() - Math.max(w.at || 0, weatherTried) > 18e5) loadWeather(); else drawWeather();
}
setInterval(() => { if (!document.hidden) autoWeather(); }, 3e5);
addEventListener('online', () => { weatherTried = 0; autoWeather(); });

const whole = (n, unit = '') => n === null || n === undefined ? '–' : Math.round(n) + unit;
const compass = deg => deg === null || deg === undefined ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
function drawWeather() {
  const w = weather(), place = w?.place, data = w?.data;
  $('weatherTown').textContent = place ? place.name : 'Choose town';
  $('weatherTown').setAttribute('aria-label', place ? 'Change town from ' + place.name : 'Choose your town');
  // The time in your town, so hours that have passed drop off an older forecast
  const there = data && new Date(Date.now() + data.offset * 1000).toISOString();
  const hours = data ? data.hours.filter(h => h.time.slice(0, 13) >= there.slice(0, 13)).slice(0, 24) : [], days = data ? data.days.filter(d => d.time >= there.slice(0, 10)) : [];
  const usable = hours.length > 0;
  $('weatherNone').hidden = !!place;
  $('weatherProblem').textContent = !place || loadingWeather && !weatherError ? '' : weatherError ? 'The weather couldn’t load. ' + weatherError + (usable ? ' Showing the last forecast.' : ' Tap Update to try again.')
    : data && !usable ? 'The saved forecast is too old to show. Tap Update.' : '';
  $('weatherBody').hidden = !usable;
  $('weatherGo').hidden = !place;
  $('weatherGo').disabled = loadingWeather;
  $('weatherAt').textContent = !place ? '' : loadingWeather ? 'Updating…' : w.at ? 'Last updated ' + new Date(w.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : 'Not updated yet.';
  const filled = [...(hours.some(h => h.fill) ? ['some hours'] : []), ...days.filter(d => d.fill).map(d => toDate(d.time).toLocaleDateString('en-GB', { weekday: 'long' }))];
  $('weatherFill').textContent = usable && filled.length ? 'ECMWF’s forecast fills gaps in the Met Office one for ' + filled.join(', ') + '.' : '';
  if (!usable) return;

  // An older forecast uses its figures for this hour, not the conditions from back then
  const fresh = Date.now() - w.at < 36e5, h = hours[0], now = fresh ? data.now : h;
  const big = el('div', 'big', whole(now.temp, '°')), words = el('div', 'words', (CODES[now.code] || ['Unknown'])[0]);
  words.append(el('small', '', fresh ? 'Feels like ' + whole(now.feels, '°') : 'Forecast for ' + h.time.slice(11)));
  const fact = (name, value, more) => { const f = el('div', 'fact'); f.append(el('small', '', name), el('b', '', value), el('small', '', more)); return f; };
  $('weatherNow').replaceChildren(skyIcon(now.code, now.day !== 0), big, words,
    fact('Rain chance', whole(h.rain, '%'), 'this hour'), fact('Wind', whole(now.wind) + ' mph ' + compass(now.from), 'gusts ' + whole(now.gust) + ' mph'));
  $('weatherHours').replaceChildren(...hours.map((x, i) => {
    const li = el('li');
    li.append(el('small', '', i ? x.time.slice(11) : 'Now'), skyIcon(x.code, x.day !== 0), el('b', '', whole(x.temp, '°')), el('span', 'rain', whole(x.rain, '%')), el('small', '', whole(x.wind) + ' ' + compass(x.from)));
    return li;
  }));
  $('weatherDays').replaceChildren(...days.map(x => {
    const li = el('li'), temp = el('span', 'temp'), name = x.time === there.slice(0, 10) ? 'Today' : toDate(x.time).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
    temp.append(el('b', '', whole(x.max, '°')), el('small', '', ' ' + whole(x.min, '°')));
    li.append(el('span', 'day', name), skyIcon(x.code), temp, el('span', 'rain', whole(x.rain, '%')), el('small', 'wind', whole(x.wind) + ' mph ' + compass(x.from)));
    return li;
  }));
}

// Choosing a town
let townSearch = 0;
function openTown() {
  $('townName').value = ''; $('townProblem').textContent = ''; $('towns').replaceChildren();
  $('townSheet').showModal();
}
$('weatherTown').onclick = $('weatherPick').onclick = openTown;
$('weatherGo').onclick = loadWeather;
$('townCancel').onclick = () => $('townSheet').close();
$('townForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('townName').value.trim(), mine = ++townSearch, say = text => { if (mine === townSearch) $('townProblem').textContent = text; };
  $('towns').replaceChildren();
  if (name.length < 2) return say('Type at least 2 letters.');
  say('Searching…');
  let list;
  const find = more => askService('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name, count: 10, language: 'en', format: 'json', ...more }));
  try { list = (await Promise.all([find({ countryCode: 'GB' }), find()])).flatMap(r => r.results || []); }      // UK places first
  catch (err) { return say('The search didn’t work. ' + err.message); }
  if (mine !== townSearch) return;
  list = list.filter((t, i) => t.name && Number.isFinite(t.latitude) && Number.isFinite(t.longitude) && list.findIndex(x => x.id === t.id) === i);
  say(list.length ? '' : 'No town found called “' + name + '”. Check the spelling, or try the nearest bigger town.');
  $('towns').replaceChildren(...list.map(t => {
    const li = el('li'), b = btn('item', t.name, '', () => {
      // Two decimal places is about 1 km: plenty for weather, and doesn't pinpoint you
      storeWeather({ place: { name: t.name, lat: +t.latitude.toFixed(2), lon: +t.longitude.toFixed(2) } });
      weatherError = ''; townSearch++;
      $('townSheet').close();
      if (!weather()) weatherError = 'This device couldn’t save your town.';
      loadingWeather ? drawWeather() : loadWeather();
    });
    b.append(el('small', '', [...new Set([t.admin2, t.admin1, t.country])].filter(x => x && x !== t.name).join(', ')));
    li.append(b);
    return li;
  }));
};

// ---- Joke of the day, from JokeAPI ----
// One joke is fetched each day and kept on this device. "safe-mode" is JokeAPI's own filter for family-friendly jokes
const JOKE = 'planner2027-joke';
let jokeBusy = false, jokeTried = 0, jokeError = '';
function joke() { try { return JSON.parse(localStorage.getItem(JOKE)); } catch (e) { return null; } }
async function loadJoke() {
  if (jokeBusy) return;
  jokeBusy = true; jokeError = ''; drawJoke();
  const day = key(new Date()), seen = joke()?.seen || [];
  try {
    const d = await askService('https://v2.jokeapi.dev/joke/Pun,Misc?safe-mode&lang=en&amount=10', 'JokeAPI');
    const good = (d.jokes || []).filter(j => j.safe === true && (j.type === 'single' ? j.joke : j.setup && j.delivery));
    const j = good.find(j => !seen.includes(j.id)) || good[0];           // one you haven't had lately, if possible
    if (!j) throw new Error('JokeAPI didn’t send a joke.');
    const saved = { day, lines: j.type === 'single' ? [j.joke] : [j.setup, j.delivery], seen: [j.id, ...seen].slice(0, 60) };
    localStorage.setItem(JOKE, JSON.stringify(saved));
  } catch (e) { jokeError = e.name === 'QuotaExceededError' ? 'This device couldn’t save it.' : e.message; }
  jokeTried = Date.now(); jokeBusy = false; drawJoke();
}
function drawJoke() {
  const j = joke(), now = new Date(), ready = j?.day === key(now);
  $('dayName').textContent = now.toLocaleDateString('en-GB', { weekday: 'long' });
  $('dayDate').textContent = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  $('jokeText').replaceChildren(...(ready ? j.lines.map(line => el('p', '', line)) : []));
  $('jokeProblem').textContent = ready ? '' : jokeBusy ? 'Finding today’s joke…' : jokeError ? 'Today’s joke couldn’t load. ' + jokeError : '';
  $('jokeAgain').hidden = ready || jokeBusy || !jokeError;
}
// Fetches once a day. If that fails, it tries again every 5 minutes while the planner is open
function autoJoke() { if (joke()?.day !== key(new Date()) && Date.now() - jokeTried > 29e4) loadJoke(); else drawJoke(); }
$('jokeAgain').onclick = loadJoke;
// Left open overnight, the planner moves on to the new day by itself
let drawnDay = key(new Date());
setInterval(() => {
  if (document.hidden) return;
  if (drawnDay !== key(new Date()) && !drag) render();
  autoGarmin(GARMIN_EVERY);
  autoRuns();
  autoRemind();
  autoPhone();
  autoJoke();
}, 6e4);
addEventListener('online', () => { jokeTried = 0; autoJoke(); autoGarmin(); autoRuns(); autoRemind(); });

function render() {
  drawnDay = key(new Date());
  const now = new Date(), t = dayView(key(now)), water = litres(t);

  // Today
  $('water').textContent = water;
  $('fill').style.height = Math.min(water / WATER_GOAL, 1) * 100 + '%';
  // Don't overwrite a box while you're typing in it
  drawSteps();

  // Fitness, always for the current week
  let gym = 0, km = 0; 
  for (const d of weekDates()) {
    const v = dayView(key(d));
    if (v.gym) gym++;
    km += +v.km || 0;
  }
  drawAgenda(); drawTop(); drawHabits(); drawCalendar(); drawWeek(); drawFitness(); drawWorkouts(); drawMuscles(); drawRuns(); autoRuns(); drawMini(); drawCharts(); drawQuarter(); drawBackup(); drawSheet(); drawMoney(); drawGarmin(); drawSync(); drawConnections(); drawReminders(); autoRemind();

  // The headline changes with each tab
  const hour = now.getHours(), w = weekDates(weekOffset);
  const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const dayMs = 864e5, utc = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const toGo = Math.round((Date.UTC(2027, 0, 1) - utc(now)) / dayMs);
  const left = Math.round((Date.UTC(2027, 11, 31) - utc(now)) / dayMs);
  const heads = {
    today: [hour < 12 ? 'Good morning.' : hour < 18 ? 'Good afternoon.' : 'Good evening.', ''],
    week: [short(w[0]) + ' to ' + short(w[6]) + '.', plural(w.reduce((n, d) => n + eventsOn(key(d)).length, 0), 'event') + ', ' + plural(w.reduce((n, d) => n + todosOn(key(d)).length, 0), 'to-do') + '.'],
    fitness: [plural(gym, 'gym session') + '.', km.toFixed(1) + ' km run this week.'],
    money: [now.toLocaleDateString('en-GB', { month: 'long' }) + '.', sheetHeadline()],
    2027: [toGo > 0 ? plural(toGo, 'day') + ' until 2027.' : left >= 0 ? plural(left, 'day') + ' left in 2027.' : '2027 is complete.',
      goalHeadline()]
  };
  $('todayCount').textContent = plural(eventsOn(key(now)).length, 'event') + ', ' + plural(todaysTodos().filter(t => !t.done).length, 'to-do') + ' left today.';
  drawJoke();
  document.querySelector('header').classList.toggle('bare', tab === 'today');      // no greeting on Today, so everything sits higher
  $('date').hidden = tab === 'today';      // Today shows the date in its own tile
  $('date').textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  [$('head1').textContent, $('head2').textContent] = heads[tab];
}

// ---------- 3. TABS ----------
const TABS = ['today', 'week', 'fitness', 'money', '2027'];
const fromUrl = () => TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today';
let tab = fromUrl();

function showTab(name) {
  document.activeElement?.blur();    // finish any half-typed number so it gets saved
  tab = name;
  moneyAt = null;
  fitDay = null;                     // Fitness always opens on today
  quarter = null;                    // and 2027 on the current quarter
  for (const n of TABS) $('view-' + n).hidden = n !== name;
  for (const b of $('tabs').querySelectorAll('button'))
    b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  $('pill').style.transform = 'translateX(' + TABS.indexOf(name) * 100 + '%)';
  history.replaceState(null, '', '#' + name);
  scrollTo(0, 0);
  render();
}
$('tabs').onclick = e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); };
addEventListener('hashchange', () => showTab(fromUrl()));

// ---------- 4. TAP ANIMATION ----------
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const release = () => document.querySelectorAll('.press').forEach(t => t.classList.remove('press'));
// Tiles shrink by 3%, but tall ones by only a few pixels, so a button can't slide out from under your finger
const squash = tile => Math.min(.03, 6 / tile.offsetHeight);
document.addEventListener('pointerdown', e => {
  const tile = !e.target.closest('#calendar, #figure') && e.target.closest('.tile');
  if (tile) { tile.style.setProperty('--press', 1 - squash(tile)); tile.classList.add('press'); }
});
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, release);
// Capture phase (true): runs before a button redraws its list and disappears
document.addEventListener('click', e => {
  const tile = e.target.closest('.tile');
  if (!tile || e.target.closest('#calendar, #figure') || calm.matches || !e.detail) return;   // e.detail is 0 for keyboard "clicks"
  const box = tile.getBoundingClientRect(), r = el('span', 'ripple');
  r.style.left = e.clientX - box.left + 'px';
  r.style.top = e.clientY - box.top + 'px';
  tile.append(r);
  r.animate([{ transform: 'scale(.4)', opacity: 1 }, { transform: 'scale(16)', opacity: 0 }], { duration: 650, easing: 'ease-out' })
    .onfinish = () => r.remove();
  tile.animate([{ transform: 'scale(' + (1 - squash(tile)) + ')' }, { transform: 'scale(' + (1 + squash(tile) * .8) + ')' }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
}, true);

// ---------- 5. BUTTONS AND BOXES ----------
$('runsGo').onclick = () => relay() ? syncRuns() : $('garminSetup').click();
$('streets').onchange = e => setStreets(e.target.checked);
$('runsMore').onclick = () => { runsShown += 10; drawRuns(); };
$('garminGo').onclick = $('stepsSync').onclick = syncGarmin;
$('garminSetup').onclick = () => {
  const r = relay();
  $('relayUrl').value = r?.url || ''; $('relayPass').value = r?.pass || ''; $('garminProblem').textContent = '';
  $('garminSheet').showModal();
};
$('makePass').onclick = () => {       // 25 random characters, without ones that look alike
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789', out = [];
  while (out.length < 25) { const n = crypto.getRandomValues(new Uint8Array(1))[0]; if (n < 248) out.push(abc[n % 31]); }
  $('relayPass').value = out.join('').match(/.{5}/g).join('-');
};
$('garminForm').onsubmit = e => {
  e.preventDefault();
  const url = $('relayUrl').value.trim().replace(/\/+$/, ''), pass = $('relayPass').value.trim(), old = relay();
  const problem = !/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(url) ? 'The address should look like https://garmin-relay.yourname.workers.dev'
    : pass.length < 20 ? 'The password needs at least 20 characters. Tap “Make a password” for a good one.' : /[^\x21-\x7e]/.test(pass) ? 'Use only letters, numbers and dashes in the password.' : '';
  $('garminProblem').textContent = problem;
  if (problem) return;
  localStorage.setItem(RELAY, JSON.stringify(old?.url === url ? { ...old, pass, wait: 0, tries: 0 } : { url, pass }));
  $('garminSheet').close();
  syncGarmin();
};
$('sheetGo').onclick = () => hasPass() ? readSheet() : signIn();
$('sheetSetup').onclick = () => {
  $('clientId').value = s.sheet?.client || '';
  $('sheetLink').value = s.sheet ? 'https://docs.google.com/spreadsheets/d/' + s.sheet.id : '';
  $('redirect').value = appAddress();
  $('sheetProblem').textContent = isSecureContext ? '' : 'Do this in the installed app. Sign-in can’t work at this test address.';
  $('sheetSheet').showModal();
};
$('copyRedirect').onclick = async () => {
  $('redirect').select();
  try { await navigator.clipboard.writeText($('redirect').value); $('copyRedirect').textContent = 'Copied'; }
  catch (e) { $('sheetProblem').textContent = 'Couldn’t copy. Press and hold the address to copy it.'; }
};
$('sheetForm').onsubmit = e => {
  e.preventDefault();
  const client = $('clientId').value.trim(), id = $('sheetLink').value.match(/\/spreadsheets\/d\/([\w-]{20,})/)?.[1];
  const problem = /^GOCSPX/i.test(client) ? 'That’s the client secret. Don’t use it anywhere. The client ID ends in .apps.googleusercontent.com.'
    : !/^[\w-]+\.apps\.googleusercontent\.com$/.test(client) ? 'The client ID should end in .apps.googleusercontent.com.'
    : !id ? 'Paste the full link to your sheet, starting with https://docs.google.com/spreadsheets/d/' : '';
  $('sheetProblem').textContent = problem;
  if (problem) return;
  if (client !== s.sheet?.client) token = null;
  s.sheet = { client, id };
  sheetError = '';
  $('sheetSheet').close();
  change();
};
$('wp').onclick = () => addWater(.25);
$('wp2').onclick = () => addWater(.5);
$('wm').onclick = () => addWater(-.25);
// Gym and distance go to the day chosen on Fitness, which is today unless you pick another
const fitEntry = () => s.days[fitKey()] ||= {};
$('gym').onclick = () => {
  const v = fitEntry(), on = dayView(fitKey()).gym;
  v.gym = !on;
  if (on && (v.g?.gym || worked(fitKey()))) v.noGym = true; else delete v.noGym;      // remember if you've overruled Garmin or a workout
  change();
};
$('km').onchange = e => { fitEntry().km = e.target.value; change(); };
$('fitDate').onchange = e => setFitDay(e.target.value);
$('prevDay').onclick = () => setFitDay(key(addDays(toDate(fitKey()), -1)));
$('nextDay').onclick = () => setFitDay(key(addDays(toDate(fitKey()), 1)));
document.querySelectorAll('form[data-l]').forEach(f => f.onsubmit = e => {
  e.preventDefault();
  const i = f.querySelector('input'), text = i.value.trim();
  if (!text) return;
  s[f.dataset.l].push({ text });
  i.value = '';
  change();
});

$('habitForm').onsubmit = e => {
  e.preventDefault();
  const i = e.target.querySelector('input'), name = i.value.trim();
  if (name) { i.value = ''; addHabit(name); }
};
$('prevWeek').onclick = () => { weekOffset--; render(); };
$('nextWeek').onclick = () => { weekOffset++; render(); };
$('thisWeek').onclick = () => { weekOffset = 0; render(); };
document.querySelectorAll('[data-add]').forEach(b => b.onclick = () =>
  openSheet('event', null, key(addDays(new Date(), b.dataset.add === 'tomorrow' ? 1 : 0))));

$('colours').onclick = () => $('colourSheet').showModal();
$('colourDone').onclick = () => $('colourSheet').close();

// The pop-up. "editing" is the item being changed, or null when adding a new one.
let editing = null;
const kind = () => $('itemForm').elements.kind.value;
function showKind() {
  const event = kind() === 'event';
  $('itemDate').required = event;
  // Events usually have a time and to-dos usually don't, so start that way until you choose
  if (!editing && !allDayChosen) $('itemAllDay').checked = !event;
  showAllDay();
}
let allDayChosen = false;
function showAllDay() {
  const all = $('itemAllDay').checked;
  $('timeBox').hidden = $('lengthBox').hidden = all;
  $('itemTime').required = !all;
  // Turning it off suggests a time: the next hour if it's today, otherwise 9 o'clock
  if (!all && !$('itemTime').value) $('itemTime').value = $('itemDate').value && $('itemDate').value !== key(new Date()) ? '09:00' : toTime(Math.min(new Date().getHours() + 1, 23) * 60);
  $('itemHint').textContent = kind() === 'event' ? '' : 'The date is optional. With no date, it stays on Today.';
}
function openSheet(type, item, date, time, allDay) {
  editing = item;
  $('itemForm').elements.kind.value = type;
  
  $('itemDelete').hidden = !item;
  $('sheetTitle').textContent = item ? (type === 'event' ? 'Edit event' : 'Edit to-do') : 'Add to your planner';
  $('itemText').value = item ? item.text : '';
  $('itemDate').value = item ? item.date || '' : date;
  $('itemTime').value = item?.time || time || '';
  $('itemMins').value = item?.mins || 60;
  allDayChosen = !!item || !!time || !!allDay;
  $('itemAllDay').checked = item ? !item.time : !!allDay;
  showKind();
  $('sheet').showModal();
}
$('kinds').onchange = showKind;
$('itemAllDay').onchange = () => { allDayChosen = true; showAllDay(); };
$('itemCancel').onclick = () => $('sheet').close();
for (const d of document.querySelectorAll('dialog')) d.onclick = e => {   // tapping outside closes it
  const b = d.getBoundingClientRect();
  if (e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) d.close();
};
$('itemDelete').onclick = () => {
  const items = isTodo(editing) ? s.todos : s.events;
  drop(items, editing);
  $('sheet').close();
  change();
};
$('itemForm').onsubmit = e => {
  e.preventDefault();
  const text = $('itemText').value.trim(), event = kind() === 'event';
  if (!text) return;
  const item = editing || {};
  item.text = text;
  item.time = $('itemAllDay').checked ? '' : $('itemTime').value;
  item.mins = +$('itemMins').value;
  item.date = $('itemDate').value || (item.time ? key(new Date()) : '');   // a time with no date means today
  const list = event ? s.events : s.todos, other = event ? s.todos : s.events;
  drop(other, item);          // switched between event and to-do
  keep(list, item);
  if (event) delete item.done;
  $('sheet').close();
  change();
};

// ---- Backup: a private file only you hold ----
function drawBackup() {
  $('backupNote').textContent = (s.lastBackup ? 'Last saved ' + toDate(s.lastBackup).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + '.' : 'No backup yet.')
    + (linked() ? ' Syncing isn’t a backup: a deletion reaches every device. Save a copy now and then.' : ' Your entries live only on this device, so save a copy now and then.');
}
async function saveFile(data, name) {
  const file = new File([JSON.stringify({ planner: 1, saved: key(new Date()), data })], name, { type: 'application/json' });
  // The installed iPhone app can't download files, so it opens the share menu ("Save to Files")
  if (navigator.standalone && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const a = el('a'), url = URL.createObjectURL(file);
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$('backup').onclick = async () => {
  const day = key(new Date());
  try { await saveFile({ ...s, lastBackup: day }, 'planner-backup-' + day + '.json'); } catch (e) {
    if (e.name !== 'AbortError') toast('Couldn’t save the backup.');   // AbortError: you closed the share menu
    return;
  }
  s.lastBackup = day;
  change();
};
$('restore').onclick = () => $('restoreFile').click();
// Only accept a file with the right shape, so a wrong file can't break the planner
function readBackup(text) {
  const d = JSON.parse(text)?.data, obj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const day = x => x === undefined || x === '' || /^\d{4}-\d\d-\d\d$/.test(x), time = x => x === undefined || x === '' || /^\d\d:\d\d$/.test(x);
  const good = obj(d) && obj(d.days) && obj(d.money) && [d.days, d.money, d.balance || {}].every(g => obj(g) && Object.values(g).every(obj))
    && [d.todos, d.goals, d.events, d.habits].every(l => Array.isArray(l) && l.every(obj))
    && [...d.todos, ...d.goals, ...d.events].every(x => typeof x.text === 'string' && day(x.date) && time(x.time))
    && (d.books === undefined || (Array.isArray(d.books) && d.books.every(b => obj(b) && typeof b.text === 'string' && b.date && day(b.date))))
    && (d.quarterGoals === undefined || (Array.isArray(d.quarterGoals) && d.quarterGoals.every(g => obj(g) && goodGoal(g))))
    && (d.exercises === undefined || (Array.isArray(d.exercises) && d.exercises.every(x => obj(x) && typeof x.name === 'string' && /^[\w-]{1,80}$/.test(x.id) && (x.part === undefined || typeof x.part === 'string'))))
    && (d.workouts === undefined || (Array.isArray(d.workouts) && d.workouts.every(w => obj(w) && goodWorkout(w))))
    && (d.body === undefined || (Array.isArray(d.body) && d.body.every(b => obj(b) && goodBody(b))))
    && d.events.every(x => x.date && typeof x.time === 'string') && d.habits.every(x => x.id && typeof x.name === 'string');
  if (!good) throw new Error('Not a planner backup');
  const safeId = x => { if (x.id !== undefined && !/^[\w-]{1,80}$/.test(x.id)) delete x.id; if (x.n !== undefined && !Number.isFinite(x.n)) delete x.n; };
  for (const l of [d.todos, d.goals, d.events, d.books || [], d.quarterGoals || []]) for (const x of l) { safeId(x); for (const e of x.log || []) safeId(e); }
  for (const x of d.exercises || []) for (const k of ['main', 'also']) if (x[k] !== undefined) { if (Array.isArray(x[k])) x[k] = x[k].filter(isMuscle); else delete x[k]; }
  for (const b of d.body || []) { safeId(b); b.id ||= randomId(); }
  for (const w of d.workouts || []) for (const x of [w, ...w.sets]) { safeId(x); x.id ||= randomId(); }
  if (d.sheet && !(typeof d.sheet.client === 'string' && typeof d.sheet.id === 'string')) delete d.sheet;
  return { ...blank(), ...d, theme: { ...blank().theme, ...(obj(d.theme) ? d.theme : {}) } };
}
$('restoreFile').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  let data;
  try { data = readBackup(await file.text()); } catch (err) { toast('That isn’t a planner backup. Nothing was changed.'); }
  e.target.value = '';
  if (!data || !confirm('Replace everything on this device with this backup?\n\nIt has ' + plural(Object.keys(data.days).length, 'day') + ' logged, ' + plural(data.events.length, 'event') + ', ' + plural(data.todos.length, 'to-do') + ', ' + plural(data.quarterGoals.length, 'quarterly goal') + ' and ' + plural(data.workouts.length, 'workout') + '.' + (linked() ? '\n\nYour other synced devices will change to match.' : ''))) return;
  const before = s;
  const use = d => { if (linked()) nameOld(d, knownHere()); s = d; change(); };
  use(data);
  toast('Backup restored', () => use(before));
};

// ---------- 6. DRAGGING IN THE CALENDAR ----------
// Touch: hold for a moment to pick up, so a normal swipe still scrolls. Mouse: just drag.
let drag = null, droppedAt = 0;
const justDropped = () => Date.now() - droppedAt < 400;   // stops a drop also counting as a tap

function startDrag(e, item, node) {
  if (drag || e.button > 0 || !e.isPrimary) return;
  drag = { item, node, id: e.pointerId, touch: e.pointerType !== 'mouse', live: false,
    x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, scroll0: scrollY, grab: e.clientY - node.getBoundingClientRect().top };
  if (drag.touch) drag.timer = setTimeout(lift, 350);
}
function lift() {
  drag.live = true;
  drag.node.classList.add('lift');
  $('dragTip').hidden = false;
  navigator.vibrate?.(15);
  autoScroll();
}
function dropSpot() {                 // which day and time is the event over?
  const cols = [...$('calGrid').querySelectorAll('.col')], grid = $('calGrid').getBoundingClientRect();
  const col = cols.find(c => drag.x < c.getBoundingClientRect().right) || cols[6], date = col.dataset.date;
  if (drag.y < grid.top) return { date, time: '' };
  const mins = calStart * 60 + Math.round((drag.y - drag.grab - grid.top) / HOUR * 4) * 15;   // 15-minute steps
  return { date, time: toTime(Math.max(calStart * 60, Math.min(mins, 23 * 60 + 45))) };
}
const spotText = p => dayName(p.date) + ', ' + (p.time || 'all day');
function moveDrag() {
  const spot = dropSpot(), tip = $('dragTip');
  drag.node.style.transform = 'translate(' + (drag.x - drag.x0) + 'px,' + (drag.y - drag.y0 + scrollY - drag.scroll0) + 'px)';
  tip.textContent = spotText(spot);
  tip.style.left = Math.max(70, Math.min(drag.x, innerWidth - 70)) + 'px';
  tip.style.top = Math.max(40, drag.y - drag.grab - 14) + 'px';
  document.querySelectorAll('#calendar .col').forEach(c => c.classList.toggle('target', c.dataset.date === spot.date));
}
function autoScroll() {               // scrolls the page when you drag near the top or bottom
  if (!drag?.live) return;
  if (drag.y < 80) scrollBy(0, -7);
  if (drag.y > innerHeight - 120) scrollBy(0, 7);
  moveDrag();
  requestAnimationFrame(autoScroll);
}
function endDrag() {
  if (!drag) return;
  clearTimeout(drag.timer);
  drag.node.classList.remove('lift');
  drag.node.style.transform = '';
  $('dragTip').hidden = true;
  document.querySelectorAll('.col.target').forEach(c => c.classList.remove('target'));
  drag = null;
}
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.live) return moveDrag();
  if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) < (drag.touch ? 8 : 5)) return;
  drag.touch ? endDrag() : lift();    // a finger that moves early is scrolling
});
document.addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const { live, item } = drag, spot = live && dropSpot();
  endDrag();
  if (!live) return;
  droppedAt = Date.now();
  const before = { date: item.date, time: item.time };
  if (spot.date === before.date && spot.time === (before.time || '')) return;
  Object.assign(item, spot);
  change();
  toast('Moved to ' + spotText(spot), () => { Object.assign(item, before); change(); });
});
document.addEventListener('pointercancel', e => { if (e.pointerId === drag?.id) endDrag(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') endDrag(); });
// Once an event is picked up, stop the page scrolling under your finger
$('calendar').addEventListener('touchmove', e => { if (drag?.live && e.cancelable) e.preventDefault(); }, { passive: false });
$('calendar').oncontextmenu = e => { if (e.target.closest('.block')) e.preventDefault(); };

// Tapping an empty space adds an event there
$('calGrid').onclick = e => {
  const col = e.target.closest('.col');
  if (!col || justDropped()) return;
  const half = Math.floor((e.clientY - col.getBoundingClientRect().top) / HOUR * 2) * 30;
  openSheet('event', null, col.dataset.date, toTime(calStart * 60 + half));
};
$('calAll').onclick = e => {
  const col = e.target.closest('.col');
  if (col && !justDropped()) openSheet('event', null, col.dataset.date, '', true);      // the all-day row
};

let toastTimer;
function toast(text, undo) {
  ($('gymSheet').open ? $('gymSheet') : document.body).append($('toast'));      // a full-screen pop-up would cover it
  $('toastText').textContent = text;
  $('undo').hidden = !undo;
  $('undo').onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, 6000);
}

// ---------- 7. START ----------
(async () => {
  let local = null;
  try { local = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  let note = 'Saved on this device only';
  try {
    const db = await window.claude?.use('db'), user = await window.claude?.use('user');
    if (db && user) {
      const r = db.doc('data/users/' + await user.id() + '/planner'), snap = await r.get();
      if (snap.exists) { s = { ...s, ...JSON.parse(JSON.stringify(snap.data())) }; ref = r; }
      else { if (local) s = { ...s, ...local }; if (!snap.metadata?.fromCache) ref = r; }
      if (ref) note = 'Synced to your account';
    } else if (local) s = { ...s, ...local };
  } catch (e) {
    if (local) s = { ...s, ...local };
    note = 'Couldn’t load synced data. Changes stay on this device.';
  }
  if (!ref) startStore();
  $('status').textContent = note;
  syncButtons(); workoutButtons(); muscleButtons(); connectionButtons(); reminderButtons();
  document.body.classList.remove('wait');
  themeButtons(); applyTheme();
  $('version').textContent = 'Planner ' + VERSION;
  showTab(tab);
  if (signedIn && hasPass()) readSheet();
  autoGarmin(); autoPhone(); autoWeather(); autoJoke(); lookReminders();
  if (!ref) startSync(); else $('syncTile').hidden = true;
})();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !document.body.classList.contains('wait')) { render(); autoGarmin(); autoPhone(); autoWeather(); autoJoke(); if (cloud) send(); }
});

// ---------- 8. WORK OFFLINE ----------
// Browsers only allow this on secure (https) addresses, so it does nothing on the Wi-Fi test address
// check.js starts the helper that does this, and keeps every file on the same version
navigator.storage?.persist?.().catch(() => {});       // ask the browser not to clear your entries
