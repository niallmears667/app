// ---------- YOUR PHONE'S CALENDAR, READ-ONLY. v2.40 ----------
// Your calendar's private link lives in your Cloudflare relay. The relay passes the calendar on, and it's read here.
// Only titles, dates and times are kept, on this device only: never in backups, sync or the code.
const PHONE = 'planner2027-phone-calendar';
let phoneBusy = false, phoneError = '', phoneDays = new Map();
function phoneCalendar() { try { return JSON.parse(localStorage.getItem(PHONE)); } catch (e) { return null; } }
function loadPhoneDays() {
  phoneDays = new Map();
  for (const [text, date, time, mins] of phoneCalendar()?.events || []) phoneDays.set(date, [...(phoneDays.get(date) || []), { text, date, time, mins, phone: true }]);
}
// Anything you've also typed into the planner yourself is shown once
const phoneOn = k => (phoneDays.get(k) || []).filter(p => !s.events.some(e => e.date === k && (e.time || '') === p.time && low(e.text) === low(p.text)));
const phoneInfo = e => toast('“' + e.text + '” is from your phone’s calendar. Change it there.');

const PHONE_WORDS = {
  password: 'The relay didn’t accept the password. Check it in Settings.', no_password: 'The relay has no password yet.',
  no_calendar: 'The relay is ready. Next, add CALENDAR_LINK in Cloudflare.', calendar_link: 'That calendar link didn’t work. Copy it again and replace CALENDAR_LINK in Cloudflare.',
  calendar_size: 'That calendar is too big to read.', dates: 'Your relay needs the new code first.', no_key: 'Your relay needs the new code first.'
};
async function syncPhone() {
  const r = relay();
  if (!r || phoneBusy) return;
  phoneBusy = true; phoneError = ''; drawConnections();
  try {
    const now = new Date(), from = addDays(now, -60), to = addDays(now, 400), found = [];
    for (let n = 0, count = 1; n < count && n < 10; n++) {
      let res, text;
      try { res = await fetch(r.url + '/calendar?n=' + n, { headers: { Authorization: 'Bearer ' + r.pass }, cache: 'no-store', credentials: 'omit' }); text = await res.text(); }
      catch (e) { throw new Error(navigator.onLine ? 'Couldn’t reach the relay.' : 'You’re offline.'); }
      if (!res.ok) { let why; try { why = JSON.parse(text).error; } catch (e) {} throw new Error(PHONE_WORDS[why] || 'The relay returned an error (' + res.status + ').'); }
      if (!/BEGIN:VCALENDAR/.test(text.slice(0, 500))) throw new Error(/^\s*\{/.test(text) ? PHONE_WORDS.no_key : PHONE_WORDS.calendar_link);
      count = +res.headers.get('X-Calendar-Count') || 1;
      found.push(...readCalendar(text, key(from), key(to)));
    }
    found.sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[2] < b[2] ? -1 : 1);
    try { localStorage.setItem(PHONE, JSON.stringify({ on: true, at: Date.now(), events: found.slice(0, 5000) })); } catch (e) { throw new Error('This device couldn’t save the calendar.'); }
    loadPhoneDays();
  } catch (e) { phoneError = e.message; }
  phoneBusy = false; if (!drag) render(); else drawConnections();
}
// Updates by itself when the planner is open, at most every 30 minutes
function autoPhone() { const p = phoneCalendar(); if (p?.on && relay() && navigator.onLine && Date.now() - p.at > 18e5) syncPhone(); }

// ---- Reading a calendar file (the iCal format that Google, Apple and Outlook share) ----
const DAY_MS = 864e5, WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WINDOWS_ZONES = { 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Pacific Standard Time': 'America/Los_Angeles', 'India Standard Time': 'Asia/Kolkata', UTC: 'UTC' };
const zoneClocks = {};
// How far ahead of UTC a time zone is at a given moment. null if the zone isn't known
function zoneOffset(zone, t) {
  if (!(zone in zoneClocks)) {
    try { zoneClocks[zone] = new Intl.DateTimeFormat('en-GB', { timeZone: WINDOWS_ZONES[zone] || zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    catch (e) { zoneClocks[zone] = null; }
  }
  if (!zoneClocks[zone]) return null;
  const p = Object.fromEntries(zoneClocks[zone].formatToParts(t).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}
// "wall" is the time on the clock in the event's own zone, held as if it were UTC. This turns it into a real moment
function momentOf(wall, zone) {
  if (zone === 'Z') return wall;
  const off = zone && zoneOffset(zone, wall);
  if (off === null || off === undefined || zone === '') { const d = new Date(wall); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime(); }
  const one = zoneOffset(zone, wall - off), two = zoneOffset(zone, wall - one);
  return wall - Math.min(one, two);      // they only differ for a time the clocks skip over in spring
}
function readWhen(value, zone = '') {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  return { wall: Date.UTC(+m[1], m[2] - 1, +m[3], +m[4] || 0, +m[5] || 0, +m[6] || 0), allDay: m[4] === undefined, zone: m[7] ? 'Z' : zone };
}
function readLength(x) {               // PT1H30M, P1D, P1W
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(x || '');
  return m ? (m[1] === '-' ? -1 : 1) * (((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY_MS + (+m[4] || 0) * 36e5 + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1e3) : 0;
}
function readBlocks(text) {
  const out = []; let ev = null, inside = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') { ev = { ex: [], extra: [] }; inside = 0; continue; }
    if (!ev) continue;
    if (line === 'END:VEVENT') { out.push(ev); ev = null; continue; }
    if (line.startsWith('BEGIN:')) { inside++; continue; }
    if (line.startsWith('END:')) { inside--; continue; }
    if (inside) continue;              // reminders inside an event
    const m = /^([A-Za-z0-9-]+)((?:;[^:;="]+=(?:"[^"]*"|[^:"])*?)*):(.*)$/.exec(line);
    if (!m) continue;
    const name = m[1].toUpperCase(), zone = /;TZID=("?)([^":;]+)\1/i.exec(m[2])?.[2] || '', v = m[3];
    if (name === 'DTSTART') ev.start = readWhen(v, zone); else if (name === 'DTEND') ev.end = readWhen(v, zone);
    else if (name === 'DURATION') ev.length = readLength(v); else if (name === 'SUMMARY') ev.text = v.replace(/\\[nN]/g, ' ').replace(/\\([,;\\])/g, '$1').trim();
    else if (name === 'RRULE') ev.rule = Object.fromEntries(v.toUpperCase().split(';').map(p => p.split('='))); else if (name === 'UID') ev.uid = v;
    else if (name === 'STATUS') ev.status = v.toUpperCase(); else if (name === 'RECURRENCE-ID') ev.replaces = readWhen(v, zone);
    else if (name === 'EXDATE') ev.ex.push(...v.split(',').map(x => readWhen(x, zone)).filter(Boolean)); else if (name === 'RDATE') ev.extra.push(...v.split(',').map(x => readWhen(x.split('/')[0], zone)).filter(Boolean));
  }
  return out.filter(e => e.start);
}
// The clock times a repeating event happens, in order, up to "last" (a wall time)
function repeats(start, rule, zone, last) {
  const freq = rule.FREQ, every = Math.max(1, +rule.INTERVAL || 1), list = x => x ? x.split(',') : null;
  const first = Math.floor(start / DAY_MS), clock = start - first * DAY_MS, d0 = new Date(start), parts = n => { const d = new Date(n * DAY_MS); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()]; };
  const months = list(rule.BYMONTH)?.map(Number), dates = list(rule.BYMONTHDAY)?.map(Number), setpos = list(rule.BYSETPOS)?.map(Number);
  const names = list(rule.BYDAY)?.map(x => { const m = /^([+-]?\d+)?(\w\w)$/.exec(x); return m && { n: +m[1] || 0, day: WEEKDAYS.indexOf(m[2]) }; }).filter(Boolean);
  const until = rule.UNTIL && readWhen(rule.UNTIL, zone), count = +rule.COUNT || Infinity, out = [];
  const between = (a, b) => {           // the days from a up to b that fit BYDAY and BYMONTHDAY
    const days = [];
    for (let n = a; n < b; n++) {
      const [y, m, d, w] = parts(n), size = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      if (dates && !dates.some(x => x > 0 ? x === d : size + x + 1 === d)) continue;
      if (names && !names.some(x => x.day === w && (!x.n || (x.n > 0 ? Math.floor((n - a) / 7) + 1 === x.n : Math.floor((b - 1 - n) / 7) + 1 === -x.n)))) continue;
      days.push(n);
    }
    return days;
  };
  const dayNo = (y, m, d) => Date.UTC(y, m, d) / DAY_MS;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq) || rule.BYWEEKNO || rule.BYYEARDAY) return [start];
  const wkst = Math.max(0, WEEKDAYS.indexOf(rule.WKST || 'MO')), week0 = first - (d0.getUTCDay() - wkst + 7) % 7, Y = d0.getUTCFullYear(), M = d0.getUTCMonth(), D = d0.getUTCDate();
  let made = 0;
  for (let i = 0; i < 40000; i++) {
    let days = [], begins;
    if (freq === 'DAILY') {
      begins = first + i * every; const [y, m, d, w] = parts(begins), size = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      if ((!names || names.some(x => x.day === w)) && (!dates || dates.some(x => x > 0 ? x === d : size + x + 1 === d))) days = [begins];
    } else if (freq === 'WEEKLY') {
      begins = week0 + i * every * 7; const on = names ? names.map(x => x.day) : [d0.getUTCDay()];
      for (let n = begins; n < begins + 7; n++) if (on.includes(parts(n)[3])) days.push(n);
    } else if (freq === 'MONTHLY') {
      const m = M + i * every; begins = dayNo(Y, m, 1);
      if (names || dates) days = between(begins, dayNo(Y, m + 1, 1)); else if (new Date(Date.UTC(Y, m, D)).getUTCDate() === D) days = [dayNo(Y, m, D)];
    } else {
      const y = Y + i * every; begins = dayNo(y, 0, 1);
      if (names && !months && !dates) days = between(begins, dayNo(y + 1, 0, 1));
      else for (const m of months || (dates ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(x => x + 1) : [M + 1])) {
        if (names || dates) days.push(...between(dayNo(y, m - 1, 1), dayNo(y, m, 1))); else if (new Date(Date.UTC(y, m - 1, D)).getUTCDate() === D) days.push(dayNo(y, m - 1, D));
      }
    }
    if (begins * DAY_MS > last) break;
    if (months) days = days.filter(n => months.includes(parts(n)[1] + 1));
    days = [...new Set(days)].sort((a, b) => a - b);
    if (setpos) days = [...new Set(setpos.map(p => p > 0 ? days[p - 1] : days[days.length + p]).filter(x => x !== undefined))].sort((a, b) => a - b);
    for (const n of days) {
      if (n < first) continue;
      const wall = n * DAY_MS + clock;
      if (until && (until.allDay ? n * DAY_MS > until.wall : momentOf(wall, zone) > momentOf(until.wall, until.zone))) return out;
      if (++made > count) return out;
      if (wall <= last) out.push(wall);
    }
  }
  return out;
}
// Everything between two days, as [title, day, time, minutes]. An empty time means all day
function readCalendar(text, from, to) {
  const all = readBlocks(text), moved = new Map(), out = [], same = w => w.allDay ? 'd' + w.wall : 't' + momentOf(w.wall, w.zone);
  for (const e of all) if (e.replaces) moved.set(e.uid, [...(moved.get(e.uid) || []), same(e.replaces)]);
  const last = Date.parse(to + 'T00:00:00Z') + 2 * DAY_MS;
  for (const e of all) {
    if (e.status === 'CANCELLED') continue;
    const { allDay, zone, wall } = e.start, at = w => momentOf(w, zone);
    const length = Math.max(0, e.end ? (allDay ? e.end.wall - wall : momentOf(e.end.wall, e.end.zone) - at(wall)) : e.length ?? (allDay ? DAY_MS : 0));
    let times = e.rule && !e.replaces ? repeats(wall, e.rule, zone, last) : [wall];
    if (!e.replaces) {
      times.push(...e.extra.map(x => x.zone === 'Z' && zone !== 'Z' && zone ? x.wall + (zoneOffset(zone, x.wall) || 0) : x.wall));
      const skip = new Set([...e.ex.map(same), ...(moved.get(e.uid) || [])]);
      times = [...new Set(times)].filter(w => !skip.has(allDay ? 'd' + w : 't' + at(w)) && !skip.has('d' + Math.floor(w / DAY_MS) * DAY_MS));
    }
    const title = (e.text || 'Busy').slice(0, 200);
    for (const w of times) {
      if (allDay) { const n = Math.max(1, Math.round(length / DAY_MS)); for (let i = 0; i < Math.min(n, 400); i++) { const k = new Date(w + i * DAY_MS).toISOString().slice(0, 10); if (k >= from && k <= to) out.push([title, k, '', 0]); } continue; }
      const a = new Date(at(w)), b = new Date(at(w) + length);
      if (length >= DAY_MS) { for (let d = a; d < b && key(d) <= to; d = addDays(d, 1)) if (key(d) >= from) out.push([title, key(d), '', 0]); continue; }
      const k = key(a); if (k >= from && k <= to) out.push([title, k, toTime(a.getHours() * 60 + a.getMinutes()), Math.max(15, Math.round(length / 6e4))]);
    }
  }
  return out;
}

// ---- The Garmin and calendar boxes on the 2027 page ----
function drawConnections() {
  const r = relay(), p = phoneCalendar(), when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  $('garminNote2').textContent = $('garminNote').textContent;
  $('garminState').textContent = !r ? '' : garminError ? 'Problem' : r.at ? 'Connected' : '';
  $('garminGo2').hidden = !r; $('garminGo2').disabled = syncing; $('garminSetup2').textContent = r ? 'Settings' : 'Set up';
  const coming = [...phoneDays].reduce((n, [k, l]) => n + (k >= key(new Date()) ? l.length : 0), 0);
  $('phoneState').textContent = phoneError ? 'Problem' : p?.on ? 'Connected' : '';
  $('phoneNote').textContent = phoneBusy ? 'Updating…' : phoneError ? phoneError + (p?.at ? ' Showing what was read on ' + when(p.at) + '.' : '')
    : p?.on ? 'Last updated ' + when(p.at) + '. ' + plural(coming, 'event') + ' coming up. To change one, use your phone’s calendar.'
    : r ? 'See your phone’s events here, next to your planner. The planner can only read them.' : 'This uses the same private relay as Garmin. Set that up first.';
  $('phoneGo').textContent = p?.on ? 'Update' : r ? 'Connect' : 'Set up relay'; $('phoneGo').disabled = phoneBusy;
  $('phoneOff').hidden = !p?.on;
}
function connectionButtons() {
  loadPhoneDays();
  $('garminGo2').onclick = syncGarmin;
  $('garminSetup2').onclick = () => $('garminSetup').click();
  $('phoneGo').onclick = () => relay() ? syncPhone() : $('garminSetup').click();
  $('phoneOff').onclick = () => { if (confirm('Stop showing your phone’s calendar on this device?')) { localStorage.removeItem(PHONE); phoneError = ''; loadPhoneDays(); render(); } };
}
