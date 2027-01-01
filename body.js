// ---------- BODY: WEIGHT, BMI AND BODY FAT. v2.61 ----------
// A reading looks like { date, time, kg, bmi, fat }. Any of the three can be missing, and then a dash is shown.
// "got" lists the Apple Health samples a reading came from, such as "kg 2027-01-05T08:01". That's how importing twice adds nothing.
// Those times are in UTC, so importing while you're in another country still recognises them.
// "off" marks an imported reading you deleted, so the next import doesn't bring it back.
const BODY = [
  ['kg', 'Weight', v => numText(v) + ' kg', 20, 400], ['bmi', 'BMI', v => numText(Math.round(v * 10) / 10), 8, 100], ['fat', 'Body fat', v => numText(Math.round(v * 10) / 10) + '%', 1, 80]
];
const BODY_RANGES = { week: ['Week', 7, 'the last 7 days'], month: ['Month', 30, 'the last 30 days'], year: ['Year', 365, 'the last year'] };
const inBody = (f, v) => { const b = BODY.find(x => x[0] === f); return Number.isFinite(v) && v >= b[3] && v <= b[4]; };
const goodBody = b => /^\d{4}-\d\d-\d\d$/.test(b.date) && /^(\d\d:\d\d)?$/.test(b.time || '') && BODY.every(([f]) => b[f] === undefined || b[f] === null || inBody(f, b[f]))
  && (b.got === undefined || (Array.isArray(b.got) && b.got.every(x => typeof x === 'string'))) && (b.off === true || BODY.some(([f]) => Number.isFinite(b[f])));
const momentKey = b => b.date + ' ' + (b.time || '12:00');
const momentMs = k => { const [d, t] = k.split(' '), day = toDate(d); return day.setHours(+t.slice(0, 2), +t.slice(3), 0, 0); };
const readings = () => s.body.filter(b => !b.off).sort((a, b) => momentKey(a) < momentKey(b) ? -1 : 1);

// ---- The Body box ----
let bodyM = 'kg', bodyR = 'month', bodyAt = null, bodyAll = false;
function drawBody() {
  const all = readings(), now = new Date();
  $('bodyStats').replaceChildren(...BODY.map(([f, name, show]) => {
    const has = all.filter(b => Number.isFinite(b[f])), latest = has.at(-1), b = btn('', '', '', () => { bodyM = f; bodyAt = null; drawBody(); });
    const change = (from, words) => {
      if (has.length < 2) return '– ' + words;
      const gap = latest[f] - from[f], text = show(Math.abs(gap));
      return (text === show(0) ? 'Same ' : (gap > 0 ? '▲ ' : '▼ ') + text + ' ') + words;
    };
    b.append(el('small', '', name), el('strong', '', latest ? show(latest[f]) : '–'), el('small', '', change(has.at(-2), 'since last')), el('small', '', change(has[0], 'since first')));
    b.setAttribute('aria-pressed', f === bodyM);
    return b;
  }));
  $('bodyRanges').replaceChildren(...Object.entries(BODY_RANGES).map(([k, [name]]) => { const b = btn('', name, '', () => { bodyR = k; bodyAt = null; drawBody(); }); b.setAttribute('aria-pressed', k === bodyR); return b; }));
  const [, name, show] = BODY.find(x => x[0] === bodyM), [, days, words] = BODY_RANGES[bodyR], from = key(addDays(now, 1 - days)), has = all.filter(b => Number.isFinite(b[bodyM])), seen = has.filter(b => b.date >= from);
  const say = text => $('bodyChart').replaceChildren(el('p', 'empty', text));
  if (!has.length) say(all.length ? 'No ' + (bodyM === 'bmi' ? 'BMI' : name.toLowerCase()) + ' readings yet.' : 'Add a reading, or paste your history from Apple Health.');
  else if (!seen.length) say('No readings in ' + words + '. Your latest was ' + shortDay(has.at(-1).date, { year: 'numeric' }) + '.');
  else lineChart($('bodyChart'), seen.map(b => ({ date: b.date, t: momentMs(momentKey(b)), value: b[bodyM] })), show, name, { at: bodyAt, set: i => { bodyAt = i; drawBody(); } });
  $('bodyMore').hidden = !all.length;
  const list = [...all].reverse(), shown = bodyAll ? list : list.slice(0, 20);
  $('bodyList').replaceChildren(...shown.map(b => {
    const li = el('li'), open = btn('item', shortDay(b.date, { year: b.date.slice(0, 4) === String(now.getFullYear()) ? undefined : 'numeric' }) + (b.time ? ', ' + b.time : ''), '', () => openBody(b));
    open.append(el('small', '', BODY.map(([f, n, text]) => (f === 'kg' ? '' : n + ' ') + (Number.isFinite(b[f]) ? text(b[f]) : '–')).join(' · ')));
    li.append(open, el('span', 'chev', '›'));
    return li;
  }));
  $('bodyEvery').hidden = list.length <= 20; $('bodyEvery').textContent = bodyAll ? 'Show fewer' : 'Show all ' + list.length;
}

// ---- Typing, editing and deleting ----
let bodyE = null;
function openBody(b) {
  const now = new Date(); bodyE = b || null;
  $('bodyHead').textContent = b ? 'Edit reading' : 'Add a reading';
  $('bodyDate').value = b ? b.date : key(now); $('bodyDate').max = key(now);
  $('bodyTime').value = b ? b.time || '' : toTime(now.getHours() * 60 + now.getMinutes());
  for (const [f] of BODY) $('body_' + f).value = b?.[f] ?? '';
  $('bodyDelete').hidden = !b; $('bodyProblem').textContent = '';
  $('bodySheet').showModal();
}
function saveBody(e) {
  e.preventDefault();
  const date = $('bodyDate').value, time = $('bodyTime').value, got = {};
  let problem = !date ? 'Choose a date.' : date > key(new Date()) ? 'That date hasn’t happened yet.' : '';
  for (const [f, name, show] of BODY) {
    const text = $('body_' + f).value; if (text === '') continue;
    got[f] = round2(+text);
    if (!problem && !inBody(f, got[f])) problem = name + ' doesn’t look right.';
  }
  if (!problem && !Object.keys(got).length) problem = 'Enter at least one figure.';
  $('bodyProblem').textContent = problem;
  if (problem) return;
  const b = bodyE || { id: randomId(), n: nextN() };
  Object.assign(b, { date, time });
  for (const [f] of BODY) if (f in got) b[f] = got[f]; else delete b[f];
  delete b.off; keep(s.body, b); bodyAt = null;
  $('bodySheet').close(); change();
}
function deleteBody() {
  const b = bodyE, was = { ...b };
  if (b.got?.length) { b.off = true; for (const [f] of BODY) delete b[f]; } else drop(s.body, b);
  bodyAt = null; $('bodySheet').close(); change();
  toast('Reading deleted', () => { delete b.off; Object.assign(b, was); keep(s.body, b); change(); });
}

// ---- Importing what the iPhone Shortcut copied ----
// It copies a label, then the dates, then the values, and Shortcuts puts each on its own line:
//   weight / 1 Jan 2027 at 08:01 / 82.4 / kg
// Lines with everything together ("weight, 2027-01-01 08:01, 82.4 kg") are understood too
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function findWhen(line) {              // returns { date, time, rest } or null
  const text = line.replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u200e\u200f]/g, ''), now = new Date();
  const clock = '(?:,?\\s*(?:at\\s+|T)?(\\d{1,2})[:.](\\d\\d)(?:[:.]\\d\\d(?:[.,]\\d+)?)?\\s*([ap]\\.?m\\.?)?\\s*(Z|[+-]\\d\\d:?\\d\\d)?)?', p2 = n => String(n).padStart(2, '0');
  let m, y, mo, d, i;
  const test = (re, pick) => { const r = new RegExp(re + clock, 'i').exec(text); if (!r) return false; m = r; [y, mo, d, i] = pick(r); return true; };
  const month = x => MONTH_NAMES.indexOf(x.slice(0, 3).toLowerCase()) + 1, names = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const ok = test('(\\d{4})-(\\d\\d)-(\\d\\d)', r => [+r[1], +r[2], +r[3], 4]) || test('(\\d{1,2})(?:st|nd|rd|th)?\\s+' + names + ',?\\s+(\\d{4})', r => [+r[3], month(r[2]), +r[1], 4])
    || test(names + '\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})', r => [+r[3], month(r[1]), +r[2], 4])
    || test('(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}|\\d\\d)(?!\\d)', r => { const yr = +r[3] < 100 ? 2000 + +r[3] : +r[3]; return +r[2] > 12 ? [yr, +r[1], +r[2], 4] : [yr, +r[2], +r[1], 4]; })      // day first, as in the UK
    || test('\\b(today|yesterday)\\b', r => { const x = addDays(now, /y/i.test(r[1][0]) ? -1 : 0); return [x.getFullYear(), x.getMonth() + 1, x.getDate(), 2]; });
  if (!ok) return null;
  let h = m[i] === undefined ? null : +m[i], min = +m[i + 1] || 0; const half = (m[i + 2] || '').toLowerCase()[0], zone = m[i + 3];
  if (half === 'p' && h < 12) h += 12; if (half === 'a' && h === 12) h = 0;
  const real = new Date(y, mo - 1, d); if (real.getMonth() !== mo - 1 || real.getDate() !== d || h > 23 || min > 59) return null;
  let date = y + '-' + p2(mo) + '-' + p2(d), time = h === null ? '' : p2(h) + ':' + p2(min);
  if (zone && time) { const t = new Date(date + 'T' + time + ':00' + (zone.length === 5 && zone !== 'Z' ? zone.slice(0, 3) + ':' + zone.slice(3) : zone)); date = key(t); time = p2(t.getHours()) + ':' + p2(t.getMinutes()); }
  return { date, time, rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/^[\s,;|]+|[\s,;|]+$/g, '') };
}
function findFigure(text) {            // "82.4 kg", "82,4", "22.1%"
  const m = /^(-?[\d.,]*\d)\s*([a-z%]*)$/i.exec(text.trim()); if (!m) return null;
  const n = m[1].includes('.') || !/,\d{1,2}$/.test(m[1]) ? m[1].replace(/,/g, '') : m[1].replace(',', '.');
  return Number.isFinite(+n) ? { v: +n, unit: m[2].toLowerCase() } : null;
}
const UNIT = /^(kg|kilograms?|lbs?|pounds?|st|stones?|g|grams?|%|percent|count)$/i;
const labelOf = t => /^(body ?mass ?index|bmi)\b/i.test(t) ? 'bmi' : /^(body ?fat( percentage)?|fat)\b/i.test(t) ? 'fat' : /^(weight|body ?mass)\b/i.test(t) ? 'kg' : null;
// Turns the copied text into samples: { f, date, time, v }. "problems" says what couldn't be matched
function readHealth(text) {
  const samples = [], problems = []; let skipped = 0, group = null; const groups = [];
  const add = (f, when, v, unit) => {
    if (f === 'kg') v = /^(lb|pound)/.test(unit) ? v * .45359237 : /^st/.test(unit) ? v * 6.35029318 : /^g/.test(unit) ? v / 1000 : v;
    if (f === 'fat' && v <= 1) v *= 100;      // Health sometimes gives 0.221 for 22.1%
    if (f !== 'kg' && v > 100) v /= 100;      // and some iPhones give 2403 for a BMI of 24.03
    v = f === 'kg' ? round2(v) : Math.round(v * 10) / 10;
    if (!inBody(f, v) || when.date > key(new Date())) { skipped++; return; }
    samples.push({ f, date: when.date, time: when.time, v });
  };
  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/[\u00a0\u202f\u2009]/g, ' ').trim(); if (!line) continue;
    const f = labelOf(line);
    if (f) { group = { f, dates: [], values: [], units: [] }; groups.push(group); line = line.replace(/^(body ?mass ?index|body ?fat percentage|body ?fat|body ?mass|weight|bmi|fat)[\s:,;|=-]*/i, ''); if (!line) continue; }
    if (!group) continue;
    const when = findWhen(line);
    if (when) { const x = when.rest && findFigure(when.rest); if (x) add(group.f, when, x.v, x.unit); else group.dates.push(when); continue; }
    if (UNIT.test(line)) { group.units.push(line.toLowerCase()); continue; }
    const x = findFigure(line); if (x) group.values.push(x);
  }
  for (const { f, dates, values, units } of groups) {
    const name = BODY.find(x => x[0] === f)[1];
    if (dates.length !== values.length) { problems.push(name + ': found ' + plural(dates.length, 'date') + ' but ' + plural(values.length, 'figure') + '.'); continue; }
    dates.forEach((w, i) => add(f, w, values[i].v, values[i].unit || units[i] || units[0] || ''));
  }
  return { samples, problems, skipped, labels: groups.length };
}
// Adds what's new. Anything imported before is skipped, even if you've since edited or deleted it
function addSamples(samples) {
  const had = new Set(s.body.flatMap(b => b.got || [])), before = s.body.length; let added = 0, known = 0;
  const when = b => [...(b.got || []).map(g => Date.parse(g.slice(g.indexOf(' ') + 1) + 'Z')), ...(b.got?.length ? [] : [momentMs(momentKey(b))])];
  const order = { kg: 0, bmi: 1, fat: 2 };
  const byMinute = new Map(); for (const b of s.body) for (const t of when(b)) byMinute.set(Math.round(t / 6e4), [...(byMinute.get(Math.round(t / 6e4)) || []), b]);
  for (const x of [...samples].sort((a, b) => order[a.f] - order[b.f] || (momentKey(a) < momentKey(b) ? -1 : 1))) {
    const ms = momentMs(momentKey(x)), k = new Date(ms).toISOString().slice(0, 16), tag = x.f + ' ' + k, minute = Math.round(ms / 6e4);
    if (had.has(tag)) { known++; continue; }
    had.add(tag);
    // The scales send the three figures within moments of each other, so they belong to one reading
    let b = null; for (const d of [0, -1, 1, -2, 2, -3, 3]) { b = (byMinute.get(minute + d) || []).find(r => !(r.got || []).some(g => g.startsWith(x.f + ' ')) && (r.got?.length || !Number.isFinite(r[x.f]) || Math.abs(r[x.f] - x.v) < .15)); if (b) break; }
    // The same weight typed by hand that day is the same weigh-in
    if (!b && x.f === 'kg') b = s.body.find(r => !r.off && !r.got?.length && r.date === x.date && Math.abs((r.kg ?? -99) - x.v) < .1);
    if (!b) { const id = hash('["body","' + k + '","' + x.f + '"]'); b = s.body.find(r => r.id === id); if (!b) { b = { id, n: nextN(), date: x.date, time: x.time }; s.body.push(b); } }
    b.got = [...(b.got || []), tag];
    if (b.off) known++;               // part of a reading you deleted
    else { if (!Number.isFinite(b[x.f])) b[x.f] = x.v; added++; }
    byMinute.set(minute, [...(byMinute.get(minute) || []), b]);
  }
  return { added, known, readings: s.body.length - before };
}
function importHealth(text) {
  const { samples, problems, skipped, labels } = readHealth(text || '');
  if (!samples.length) return { ok: false, words: !text?.trim() ? 'There’s nothing copied. Run the shortcut first, then come back and try again.' : !labels ? 'That isn’t from the shortcut. It should have the words weight, bmi and body fat in it.'
    : problems.length ? problems.join(' ') + ' In the shortcut’s Text, each label needs Start Date and then Value.' : skipped ? 'The figures don’t look right. If your weight is in stone or pounds, add Unit under Value in the shortcut.' : 'No readings were found. Check Health has data, and that Shortcuts is allowed to read it.' };
  const was = JSON.stringify(s.body), r = addSamples(samples);
  bodyAt = null; if (r.added) change();
  const text2 = !r.added ? 'Nothing new. All ' + samples.length + ' figures were already here.' : (r.readings ? plural(r.readings, 'reading') + ' added' : 'Readings updated') + (r.known ? ', the rest were already here' : '') + '.';
  toast(text2 + (problems.length ? ' Not read: ' + problems.join(' ') : '') + (skipped ? ' ' + plural(skipped, 'figure') + ' skipped because ' + (skipped === 1 ? 'it doesn’t' : 'they don’t') + ' look right.' : ''), r.added ? () => { s.body = JSON.parse(was); change(); } : undefined);
  return { ok: true };
}
async function pasteHealth() {
  let text = null;
  try { text = await navigator.clipboard.readText(); } catch (e) {}       // refused, or not a secure address: paste by hand instead
  const r = text === null ? { words: 'Press and hold in the box, then tap Paste.' } : importHealth(text);
  if (r.ok) return;
  $('pasteText').value = text || ''; $('pasteProblem').textContent = r.words;
  $('bodyPaste').showModal();
}
function bodyButtons() {
  $('bodyAdd').onclick = () => openBody();
  $('bodyHealth').onclick = pasteHealth;
  $('bodyForm').onsubmit = saveBody; $('bodyCancel').onclick = () => $('bodySheet').close(); $('bodyDelete').onclick = deleteBody;
  $('bodyEvery').onclick = () => { bodyAll = !bodyAll; drawBody(); };
  $('pasteForm').onsubmit = e => { e.preventDefault(); const r = importHealth($('pasteText').value); if (r.ok) $('bodyPaste').close(); else $('pasteProblem').textContent = r.words; };
  $('pasteCancel').onclick = () => $('bodyPaste').close();
  addEventListener('resize', () => { if (tab === 'fitness') drawBody(); });
}
