// ---------- WORKOUT LOG AND PROGRESS. v2.61 ----------
// A workout looks like { date, start, end, parts: ['Chest'], sets: [{ x: exercise id, kg, reps }] }. No "end" means it's still going.
// An exercise looks like { name, part, body }. body: true means bodyweight, so only reps are logged
const PARTS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'];
// Suggestions. A * marks a bodyweight exercise
const STARTERS = Object.entries({
  Chest: 'Bench press, Incline dumbbell press, Chest fly, Chest press machine, Press-up*, Dip*',
  Back: 'Deadlift, Lat pulldown, Seated cable row, Barbell row, Dumbbell row, Pull-up*, Chin-up*',
  Shoulders: 'Overhead press, Dumbbell shoulder press, Lateral raise, Face pull, Rear delt fly',
  Arms: 'Dumbbell curl, Hammer curl, Barbell curl, Triceps pushdown, Skull crusher',
  Legs: 'Squat, Leg press, Romanian deadlift, Leg curl, Leg extension, Calf raise, Lunge, Bodyweight squat*',
  Core: 'Cable crunch, Sit-up*, Hanging leg raise*, Russian twist*'
}).flatMap(([part, names]) => names.split(', ').map(n => ({ name: n.replace('*', ''), part, body: n.endsWith('*') })));
const partOf = x => x.part || STARTERS.find(y => low(y.name) === low(x.name))?.part || 'Other';
const round2 = n => Math.round(n * 100) / 100;
const goodWorkout = w => /^\d{4}-\d\d-\d\d$/.test(w.date) && Number.isFinite(w.start) && (w.end === undefined || Number.isFinite(w.end)) && Array.isArray(w.sets)
  && (w.parts === undefined || (Array.isArray(w.parts) && w.parts.every(p => typeof p === 'string')))
  && w.sets.every(t => t && typeof t.x === 'string' && Number.isFinite(t.reps) && t.reps > 0 && (t.kg === null || t.kg === undefined || (Number.isFinite(t.kg) && t.kg >= 0)));
// The same name always gets the same id, so an exercise added on two devices is still one exercise
function exerciseFor(name, body, part) {
  const old = s.exercises.find(x => low(x.name) === low(name));
  if (old) return old;
  let id; for (let n = 0; !id; n++) { const h = hash(entryKey('exercise', { name }) + n); if (!s.exercises.some(x => x.id === h)) id = h; }
  return { id, name, body: !!body, part: part || partOf({ name }) };      // only added to your list once you log a set
}
const exercise = id => s.exercises.find(x => x.id === id) || { id, name: 'Deleted exercise', body: false, part: 'Other' };
const byStart = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start;
const worked = k => s.workouts.some(w => w.date === k && w.sets.length);
const activeWorkout = () => s.workouts.filter(w => !w.end).sort(byStart).at(-1);
const setsOf = (w, id) => w.sets.filter(t => t.x === id);
const setWords = (t, x = exercise(t.x)) => x.body || t.kg === null || t.kg === undefined ? plural(t.reps, 'rep') : numText(t.kg) + ' kg × ' + t.reps;
const shortDay = (k, more) => toDate(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...more });
const minutes = w => { const m = Math.round((w.end - w.start) / 6e4); return key(new Date(w.start)) === w.date && m > 0 && m < 360 ? m : 0; };
// The sets from the most recent earlier workout that had this exercise
function lastTime(id, w) {
  const old = s.workouts.filter(o => o !== w && byStart(o, w) < 0 && o.sets.some(t => t.x === id)).sort(byStart).at(-1);
  return old && { date: old.date, sets: setsOf(old, id) };
}

// Exercises for one body part: yours first, most recent at the top, then suggestions. A search looks in every part
function exerciseList(part, find = '') {
  const used = new Map();
  for (const w of [...s.workouts].sort(byStart)) for (const t of w.sets) { used.delete(t.x); used.set(t.x, w); }
  const mine = [...used.keys()].reverse().map(exercise).concat(s.exercises.filter(x => !used.has(x.id)));
  const rest = STARTERS.filter(y => !mine.some(x => low(x.name) === low(y.name)));
  return [...mine, ...rest].filter(x => find ? low(x.name).includes(find) : partOf(x) === part).map(x => {
    const w = x.id && used.get(x.id), t = w && setsOf(w, x.id).reduce((a, b) => (b.kg || 0) > (a.kg || 0) || (x.body && b.reps > a.reps) ? b : a);
    return { x, words: (w ? 'Last: ' + setWords(t, x) + ', ' + shortDay(w.date) : x.id ? 'Not logged yet' : 'Suggestion') + (x.body ? ' · bodyweight' : '') };
  });
}
const hasOther = () => s.exercises.some(x => partOf(x) === 'Other');
function partTabs(box, parts, chosen, pick) {
  box.replaceChildren(...parts.map(p => { const b = btn('', p, '', () => pick(p)); b.setAttribute('aria-pressed', p === chosen); return b; }));
}

// ---- The Workout box at the bottom of the Fitness page ----
let allWorkouts = false, partM = null, progE = null;      // the body part and exercise being looked at
function drawWorkouts() {
  const w = activeWorkout(), today = key(new Date()), done = s.workouts.filter(x => x.end).sort(byStart).reverse(), shown = allWorkouts ? done : done.slice(0, 3);
  $('workoutGo').textContent = w ? 'Continue workout' : 'Start workout';
  $('workoutNow').textContent = !w ? '' : (w.date === today ? 'In progress: ' : 'Not finished, from ' + shortDay(w.date) + ': ') + plural(w.sets.length, 'set') + ' so far.';
  $('workoutNow').hidden = !w;
  const recent = [...s.workouts].sort(byStart).at(-1)?.sets.at(-1);
  if (!partM) { partM = recent ? partOf(exercise(recent.x)) : 'Chest'; if (recent) progE = exercise(recent.x); }
  partTabs($('partTabs'), hasOther() || partM === 'Other' ? [...PARTS, 'Other'] : PARTS, partM, p => {
    partM = p; progAt = null;
    progE = exerciseList(p).find(e => e.x.id && sessions(e.x).length)?.x || null;
    drawWorkouts();
  });
  if (progE) progE = s.exercises.find(x => x.id === progE.id) || (STARTERS.some(y => y.name === progE.name) ? progE : null);
  $('partList').replaceChildren(...exerciseList(partM).map(({ x, words }) => {
    const li = el('li'), b = btn('item', x.name, '', () => {
      progE = x.id ? x : exerciseFor(x.name, x.body, x.part); progAt = null; drawWorkouts();
      if (innerWidth < 900) $('progTile').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' });
    });
    b.setAttribute('aria-pressed', !!progE && low(progE.name) === low(x.name));
    b.append(el('small', '', words)); li.append(b, el('span', 'chev', '›'));
    return li;
  }));
  $('exAdd').textContent = '+ Add your own ' + (partM === 'Other' ? '' : partM.toLowerCase() + ' ') + 'exercise';
  $('recentHead').hidden = !done.length;
  $('workoutList').replaceChildren(...shown.map(x => {
    const li = el('li'), count = new Set(x.sets.map(t => t.x)).size, m = minutes(x), b = btn('item', shortDay(x.date) + ' · ' + partsOf(x).join(', '), 'Open workout from ' + shortDay(x.date), () => openWorkout(x));
    b.append(el('small', '', plural(count, 'exercise') + ', ' + plural(x.sets.length, 'set') + (m ? ', ' + m + ' min' : '')));
    li.append(b, el('span', 'chev', '›'));
    return li;
  }));
  $('workoutAll').hidden = done.length <= 3;
  $('workoutAll').textContent = allWorkouts ? 'Show fewer' : 'Show all ' + done.length;
  if ($('gymSheet').open && gymW) drawGym();
  drawProgress();
}
// The body parts in a workout: the ones you chose, plus any you went on to do
const partsOf = w => [...PARTS, 'Other'].filter(p => w.parts?.includes(p) || w.sets.some(t => partOf(exercise(t.x)) === p));

// Adding or changing an exercise
let exE = null;
function openExercise(x) {
  exE = x || null;
  const logged = x ? s.workouts.reduce((n, w) => n + setsOf(w, x.id).length, 0) : 0;
  $('exHead').textContent = x ? 'Edit exercise' : 'Add an exercise';
  $('exName').value = x?.name || '';
  $('exPart').replaceChildren(...[...PARTS, 'Other'].map(p => { const o = el('option', '', p); o.value = p; return o; }));
  $('exPart').value = x ? partOf(x) : partM;
  startChosen(x);
  $('exBody').checked = !!x?.body; $('exBody').disabled = !!logged;
  $('exHint').textContent = logged ? plural(logged, 'set') + ' logged, so it can’t be deleted or switched between weight and reps.' : '';
  $('exDelete').hidden = !x || !!logged || !s.exercises.includes(x);
  $('exProblem').textContent = '';
  $('exSheet').showModal();
}
function saveExercise(e) {
  e.preventDefault();
  const name = $('exName').value.trim(), part = $('exPart').value, body = $('exBody').checked;
  const problem = !name ? 'Give it a name.' : s.exercises.some(y => y !== exE && low(y.name) === low(name)) ? 'You already have an exercise called “' + name + '”.' : '';
  $('exProblem').textContent = problem;
  if (problem) return;
  const x = exE || exerciseFor(name, body, part);
  Object.assign(x, { name, part, body, ...readChosen() }); keep(s.exercises, x);
  partM = part; progE = x; progAt = null;
  $('exSheet').close(); change();
}

// ---- Logging, full screen, with everything you tap near the bottom ----
let gymW = null, gymX = null, editSet = null, picking = false, loggedAt = 0;
let choosing = false, partG = null, unsaved = false;      // choosing body parts; the tab showing; a workout with nothing logged yet
function openWorkout(w) {
  gymW = w; editSet = null; unsaved = !s.workouts.includes(w);
  const lastSet = w.sets.at(-1);
  gymX = lastSet ? exercise(lastSet.x) : null;
  picking = !gymX; choosing = picking && !partsOf(w).length;
  partG = gymX ? partOf(gymX) : partsOf(w)[0] || null;
  $('pickName').value = ''; $('gymProblem').textContent = ''; $('gymMore').open = false;
  if (gymX) fillFrom(lastSet);
  drawGym();
  $('toast').hidden = true;
  $('gymSheet').showModal();
  document.activeElement?.blur();                // don't bring the keyboard up straight away
}
// Nothing is saved until you log your first set, so opening this by accident leaves nothing behind
const newWorkout = parts => ({ id: randomId(), n: nextN(), date: key(new Date()), start: Date.now(), parts, sets: [] });
function startWorkout() { openWorkout(activeWorkout() || newWorkout([])); }
function logNow(x) {
  const w = activeWorkout() || newWorkout([partOf(x)]);
  openWorkout(w); chooseExercise(x);
}
function fillFrom(t) { if (t) { $('setKg').value = t.kg ?? ''; $('setReps').value = t.reps; } }
function chooseExercise(x) {
  gymX = x; picking = choosing = false; partG = partOf(x); editSet = null; $('pickName').value = ''; $('pickBody').checked = false; $('gymProblem').textContent = '';
  const now = setsOf(gymW, x.id).at(-1), before = lastTime(x.id, gymW)?.sets[0];
  $('setKg').value = ''; $('setReps').value = '';
  fillFrom(now || before);
  drawGym();
  $('gymBody').scrollTop = 0;
}
function drawGym() {
  const w = gymW, x = gymX;
  if (!unsaved && !s.workouts.includes(w)) { $('gymSheet').close(); return; }       // deleted on another device
  const live = !w.end;
  $('gymTitle').textContent = live ? 'Workout' : shortDay(w.date);
  drawTime();
  $('gymFinish').textContent = live ? 'Finish' : 'Done';
  $('gymLog').hidden = $('gymPad').hidden = picking;
  $('gymPick').hidden = $('pickForm').hidden = !picking || choosing;
  $('gymParts').hidden = $('partsPad').hidden = !choosing;
  $('gymMore').hidden = unsaved;
  if (document.activeElement !== $('gymDate')) $('gymDate').value = w.date;
  $('gymDate').max = key(new Date());
  if (choosing) return drawParts();
  if (picking) return drawPicker();

  const ids = [...new Set(w.sets.map(t => t.x))];
  $('gymDone').hidden = ids.length < 2 && (!ids.length || ids[0] === x.id);
  $('gymDone').replaceChildren(...ids.map(id => {
    const b = btn('', exercise(id).name + ' · ' + setsOf(w, id).length, '', () => chooseExercise(exercise(id)));
    b.setAttribute('aria-pressed', id === x.id);
    return b;
  }));
  const before = lastTime(x.id, w), mine = setsOf(w, x.id), rest = before ? before.sets.slice(mine.length) : [];
  $('lastHead').textContent = before ? 'Last time, ' + shortDay(before.date) : 'Last time';
  $('lastNone').hidden = !!before;
  $('lastSets').replaceChildren(...(before?.sets || []).map((t, i) => {
    const b = btn(i < mine.length ? 'used' : '', setWords(t, x), 'Use ' + setWords(t, x), () => { editSet = null; fillFrom(t); drawGym(); });
    return b;
  }));
  $('copyLast').hidden = !rest.length;
  $('copyLast').textContent = mine.length ? 'Copy the other ' + rest.length : before?.sets.length === 1 ? 'Copy it' : 'Copy all ' + rest.length;
  $('setsHead').textContent = live ? 'This workout' : 'Sets';
  $('gymSets').replaceChildren(...(mine.length ? mine.map((t, i) => {
    const li = el('li', t === editSet ? 'editing' : ''), b = btn('item', '', 'Edit set ' + (i + 1) + ': ' + setWords(t, x), () => { editSet = t; fillFrom(t); $('gymProblem').textContent = ''; drawGym(); });
    b.append(el('small', '', i + 1), el('b', '', setWords(t, x)), el('small', 'edit', 'Edit'));
    li.append(b, btn('del', '×', 'Delete set ' + (i + 1), () => removeSet(t)));
    return li;
  }) : [el('li', 'empty', 'No sets yet.')]));

  $('gymName').textContent = x.name;
  $('kgBox').hidden = !!x.body;
  $('setCancel').hidden = !editSet; $('gymSwap').hidden = !!editSet;
  drawLogButton();
}
// These two change by themselves, so they're updated alone. Redrawing the list could lose a tap
function drawTime() {
  const w = gymW, sets = plural(w.sets.length, 'set');
  $('gymTime').textContent = w.end ? sets + (minutes(w) ? ', ' + minutes(w) + ' min' : '')
    : (w.date === key(new Date()) ? Math.max(0, Math.floor((Date.now() - w.start) / 6e4)) + ' min, ' : shortDay(w.date) + ', ') + sets;
}
function drawLogButton() {
  const mine = setsOf(gymW, gymX.id);
  $('setLog').textContent = editSet ? 'Save set ' + (mine.indexOf(editSet) + 1) : Date.now() - loggedAt < 1200 ? '✓ Set ' + mine.length + ' logged' : 'Log set ' + (mine.length + 1);
}
function drawParts() {
  const mine = gymW.parts ||= [];
  $('partChoices').replaceChildren(...PARTS.map(p => {
    const b = btn('', p, '', () => { if (mine.includes(p)) drop(mine, p); else mine.push(p); if (!unsaved) change(); drawParts(); });
    b.setAttribute('aria-pressed', mine.includes(p));
    return b;
  }));
  $('partsGo').textContent = mine.length ? 'Next: ' + PARTS.filter(p => mine.includes(p)).join(', ') : 'Skip, show all';
}
function drawPicker() {
  const find = low($('pickName').value), chosen = partsOf(gymW), tabs = chosen.length ? chosen : hasOther() ? [...PARTS, 'Other'] : PARTS;
  if (!tabs.includes(partG)) partG = tabs[0];
  partTabs($('pickParts'), tabs, find ? null : partG, p => { partG = p; $('pickName').value = ''; drawPicker(); $('gymBody').scrollTop = 0; });
  $('pickParts').append(btn('more', 'Body parts', 'Change body parts', () => { choosing = true; drawGym(); }));
  const rows = exerciseList(partG, find);
  $('pickList').replaceChildren(...rows.map(({ x, words }) => {
    const li = el('li'), b = btn('item', x.name, '', () => chooseExercise(x.id ? x : exerciseFor(x.name, x.body, x.part)));
    const here = x.id ? setsOf(gymW, x.id).length : 0;
    b.append(el('small', '', here ? '✓ ' + plural(here, 'set') + ' done in this workout' : words));
    li.append(b);
    return li;
  }));
  if (!rows.length) $('pickList').append(el('li', 'empty', find ? 'No match. Add it below.' : 'Nothing here yet. Add your own below.'));
  $('pickNew').hidden = !find || rows.some(e => low(e.x.name) === find);
  $('pickAdd').textContent = 'Add “' + $('pickName').value.trim() + '” to ' + partG;
  $('pickBack').hidden = !gymX;
}
function logSet() {
  const x = gymX, kg = x.body ? null : $('setKg').value === '' ? NaN : round2(+$('setKg').value), reps = +$('setReps').value;
  const problem = !x.body && !(kg > 0) ? 'Enter a weight above 0 kg.' : kg > 1000 ? 'That weight looks too high.' : !Number.isInteger(reps) || reps < 1 || reps > 1000 ? 'Enter the reps as a whole number.' : '';
  $('gymProblem').textContent = problem;
  if (problem || (!editSet && Date.now() - loggedAt < 350)) return;     // a double tap counts once
  document.activeElement?.blur();
  if (editSet) { editSet.kg = kg; editSet.reps = reps; if (!gymW.sets.includes(editSet)) gymW.sets.push(editSet); editSet = null; }
  else { addSets([{ kg, reps }]); loggedAt = Date.now(); setTimeout(() => { if ($('gymSheet').open && !picking) drawLogButton(); }, 1250); navigator.vibrate?.(15); }
  keep(s.workouts, gymW); change();
  $('gymSets').lastElementChild?.scrollIntoView({ block: 'nearest' });
}
function addSets(list) {
  keep(s.exercises, gymX);
  const day = s.days[gymW.date]; if (day?.noGym) delete day.noGym;       // logging a set means you went
  const added = list.map(t => ({ id: randomId(), n: nextN(), x: gymX.id, kg: t.kg ?? null, reps: t.reps }));
  gymW.sets.push(...added); unsaved = false;
  return added;
}
function removeSet(t) {
  const w = gymW, i = w.sets.indexOf(t);
  drop(w.sets, t); if (editSet === t) editSet = null;
  change();
  toast('Set deleted', () => { w.sets.splice(i, 0, t); keep(s.workouts, w); change(); });
}
function finishWorkout() {
  const w = gymW;
  if (!w.sets.length) { drop(s.workouts, w); change(); toast('Nothing was logged, so nothing was saved.'); }
  else if (!w.end) {
    // If you forgot to finish, it ends at your last set
    w.end = Math.max(w.start + 1, w.date === key(new Date()) ? Date.now() : Math.max(...w.sets.map(t => t.n || 0)));
    change(); toast('Workout saved: ' + plural(w.sets.length, 'set') + '.');
  }
  $('gymSheet').close();
}
function nudge(box, by) { const v = Math.max(0, round2((+box.value || 0) + by)); box.value = v; $('gymProblem').textContent = ''; }

// ---- Progress ----
// Epley's formula for a one-rep max: weight × (1 + reps ÷ 30). One rep is simply that weight
const epley = (kg, reps) => reps === 1 ? kg : kg * (1 + reps / 30);
const kgText = n => numText(Math.round(n * 10) / 10) + ' kg';
const MEASURES = {
  top: ['Heaviest', kgText], max: ['Est. 1-rep max', kgText], volume: ['Volume', n => Math.round(n).toLocaleString('en-GB') + ' kg'],
  reps: ['Most reps', n => plural(n, 'rep')], total: ['Total reps', n => plural(n, 'rep')]
};
const measuresFor = x => x.body ? ['reps', 'total'] : ['top', 'max', 'volume'];
// One row per day the exercise was done
function sessions(x) {
  const days = new Map();
  for (const w of [...s.workouts].sort(byStart)) for (const t of setsOf(w, x.id)) {
    const d = days.get(w.date) || { date: w.date, top: 0, max: 0, volume: 0, reps: 0, total: 0, sets: [] }, kg = t.kg || 0;
    if (kg > d.top) { d.top = kg; d.topReps = t.reps; }
    d.max = Math.max(d.max, epley(kg, t.reps)); d.volume += kg * t.reps;
    d.reps = Math.max(d.reps, t.reps); d.total += t.reps; d.sets.push(t);
    days.set(w.date, d);
  }
  return [...days.values()];
}
let progM = 'top', progAt = null;     // the measure and point being looked at
function drawProgress() {
  const x = progE, rows = x ? sessions(x) : [], measures = measuresFor(x || {});
  $('progName').textContent = x ? x.name : 'Progress';
  $('progLog').hidden = !x; $('progEdit').hidden = !x;
  $('progNone').hidden = !!rows.length; $('progBody').hidden = !rows.length;
  $('progNone').textContent = x ? 'Nothing logged yet. Your chart and personal bests will appear here.' : 'Tap an exercise to see its progress or log it.';
  if (!rows.length) return;
  if (!measures.includes(progM)) progM = measures[0];
  $('progKinds').replaceChildren(...measures.map(m => { const b = btn('', MEASURES[m][0], '', () => { progM = m; drawProgress(); }); b.setAttribute('aria-pressed', m === progM); return b; }));
  lineChart($('progChart'), rows.map(r => ({ date: r.date, value: r[progM] })), MEASURES[progM][1], x.name + ', ' + MEASURES[progM][0]);

  const first = rows[0], now = rows.at(-1);
  $('progTable').replaceChildren(...measures.map(m => {
    const [name, show] = MEASURES[m], best = rows.reduce((a, b) => b[m] > a[m] ? b : a), gap = now[m] - first[m], pc = first[m] ? Math.round(gap / first[m] * 100) : 0;
    const tr = el('tr'), th = el('th', '', name), b = el('td', '', show(best[m])), c = el('td');
    th.scope = 'row';
    b.append(el('small', '', (m === 'top' ? '× ' + best.topReps + ', ' : '') + shortDay(best.date, { weekday: undefined })));
    const small = show(Math.abs(gap));
    c.append(rows.length < 2 ? '–' : small === show(0) ? 'No change' : (gap > 0 ? '+' : '−') + small);
    if (rows.length > 1 && small !== show(0)) c.append(el('small', '', (gap > 0 ? '▲ ' : '▼ ') + Math.abs(pc) + '%'));
    tr.append(th, b, c);
    return tr;
  }));
  $('progSince').textContent = rows.length < 2 ? 'Do this exercise on another day to see your change.' : 'Change compares your first time (' + shortDay(first.date, { weekday: undefined, year: 'numeric' }) + ') with your latest (' + shortDay(now.date, { weekday: undefined }) + ').';
  $('progEpley').hidden = !!x.body;
  $('progAll').replaceChildren(...[...rows].reverse().map(r => { const li = el('li'); li.append(el('b', '', shortDay(r.date)), el('span', '', r.sets.map(t => setWords(t, x)).join(', '))); return li; }));
}
// A line with a dot for each day. Tap or slide along it to read a value
// "spot" says which point is being read, and what to do when another is chosen
function lineChart(box, points, show, name, spot = { at: progAt, set: i => { progAt = i; drawProgress(); } }) {
  const W = box.clientWidth, H = 170, L = 46, R = 12, T = 10, B = 24;
  if (!W) return;                       // the page isn't showing
  const at = Math.min(spot.at ?? points.length - 1, points.length - 1), values = points.map(p => p.value);
  let lo = Math.min(...values), hi = Math.max(...values);
  const spread = hi - lo || hi * .2 || 1, pow = 10 ** Math.floor(Math.log10(spread / 2)), step = [1, 2, 2.5, 5, 10].find(n => n * pow >= spread / 2) * pow;
  lo = Math.max(0, Math.floor(lo / step) * step); hi = Math.ceil(hi / step) * step; if (hi === lo) { hi += step; lo = Math.max(0, lo - step); }
  const day = p => p.t ?? toDate(p.date).getTime(), t0 = day(points[0]), t1 = day(points.at(-1));
  const X = p => t1 === t0 ? (L + W - R) / 2 : L + 8 + (day(p) - t0) / (t1 - t0) * (W - L - R - 16), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const make = (tag, attrs, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; svg.append(e); return e; };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('height', H); svg.setAttribute('tabindex', 0); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', name + '. ' + points.length + (points.length === 1 ? ' reading' : ' readings') + ', latest ' + show(values.at(-1)) + '. Use the arrow keys to read each one.');
  for (let v = lo; v <= hi + step / 1e3; v += step) { make('line', { class: 'grid', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }); make('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end' }, v >= 10000 ? numText(v / 1000) + 'k' : numText(v)); }
  const label = p => shortDay(p.date, { weekday: undefined });
  if (t1 === t0) make('text', { x: X(points[0]), y: H - 6, 'text-anchor': 'middle' }, label(points[0]));
  else { make('text', { x: L, y: H - 6 }, label(points[0])); make('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, label(points.at(-1))); }
  make('line', { class: 'here', x1: X(points[at]), x2: X(points[at]), y1: T, y2: H - B });
  if (points.length > 1) make('path', { class: 'trend', d: 'M' + points.map(p => X(p).toFixed(1) + ' ' + Y(p.value).toFixed(1)).join('L') });
  points.forEach((p, i) => { if (points.length <= 40 || i === at) make('circle', { class: i === at ? 'dot on' : 'dot', cx: X(p), cy: Y(p.value), r: i === at ? 6 : 4 }); });
  const read = el('div', 'readout', show(values[at]) + ' ');
  read.append(el('small', '', shortDay(points[at].date, { year: points[at].date.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })));
  const pick = e => {
    const x = e.clientX - svg.getBoundingClientRect().left, i = points.reduce((a, p, j) => Math.abs(X(p) - x) < Math.abs(X(points[a]) - x) ? j : a, 0);
    if (i !== at) spot.set(i === points.length - 1 ? null : i);
  };
  svg.onpointerdown = pick;
  svg.onpointermove = e => { if (e.pointerType === 'mouse' || e.buttons) pick(e); };
  svg.onkeydown = e => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!by) return;
    e.preventDefault(); const i = Math.max(0, Math.min(points.length - 1, at + by)); spot.set(i === points.length - 1 ? null : i); box.querySelector('svg')?.focus();
  };
  box.replaceChildren(read, svg);
}

function workoutButtons() {
  $('workoutGo').onclick = startWorkout;
  $('workoutAll').onclick = () => { allWorkouts = !allWorkouts; drawWorkouts(); };
  $('gymBack').onclick = () => { if (choosing && (gymX || partsOf(gymW).length && !unsaved)) { choosing = false; return drawGym(); } if (!gymW.sets.length) finishWorkout(); else $('gymSheet').close(); };      // a workout that's going stays going
  $('gymFinish').onclick = finishWorkout;
  $('partsGo').onclick = () => { choosing = false; picking = true; partG = partsOf(gymW)[0] || 'Chest'; drawGym(); $('gymBody').scrollTop = 0; };
  $('gymSwap').onclick = () => { picking = true; partG = partOf(gymX); editSet = null; drawGym(); $('gymBody').scrollTop = 0; };
  $('pickBack').onclick = () => { picking = false; drawGym(); };
  $('pickName').oninput = drawPicker;
  $('pickForm').onsubmit = e => {
    e.preventDefault();
    const name = $('pickName').value.trim(); if (!name) return;
    const known = STARTERS.find(y => low(y.name) === low(name));
    chooseExercise(known ? exerciseFor(known.name, known.body, known.part) : exerciseFor(name, $('pickBody').checked, partG));
  };
  $('kgLess').onclick = () => nudge($('setKg'), -2.5); $('kgMore').onclick = () => nudge($('setKg'), 2.5);
  $('repsLess').onclick = () => nudge($('setReps'), -1); $('repsMore').onclick = () => nudge($('setReps'), 1);
  for (const id of ['setKg', 'setReps']) { $(id).onfocus = () => $(id).select(); $(id).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $(id).blur(); } }; }
  $('setLog').onclick = logSet;
  $('setCancel').onclick = () => { editSet = null; fillFrom(setsOf(gymW, gymX.id).at(-1)); $('gymProblem').textContent = ''; drawGym(); };
  $('copyLast').onclick = () => {
    const w = gymW, before = lastTime(gymX.id, w), added = addSets(before.sets.slice(setsOf(w, gymX.id).length));
    keep(s.workouts, w); fillFrom(added.at(-1)); change();
    toast(plural(added.length, 'set') + ' copied', () => { for (const t of added) drop(w.sets, t); change(); });
  };
  $('gymDate').onchange = e => { if (e.target.value && e.target.value <= key(new Date())) { gymW.date = e.target.value; change(); } else e.target.value = gymW.date; };
  $('gymDelete').onclick = () => { if (confirm('Delete this whole workout?')) { drop(s.workouts, gymW); $('gymSheet').close(); change(); } };
  $('progLog').onclick = () => logNow(progE);
  $('progEdit').onclick = () => openExercise(progE);
  $('exAdd').onclick = () => openExercise();
  $('exForm').onsubmit = saveExercise;
  $('exCancel').onclick = () => $('exSheet').close();
  $('exDelete').onclick = () => { drop(s.exercises, exE); progE = null; $('exSheet').close(); change(); };
  addEventListener('resize', () => { if (tab === 'fitness') drawProgress(); });
  setInterval(() => { if ($('gymSheet').open && !document.hidden) drawTime(); }, 3e4);      // keeps the minutes up to date
}
