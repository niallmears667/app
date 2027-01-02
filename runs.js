// ---------- RUNNING: YOUR RUNS FROM GARMIN. v3.06 ----------
// The list of runs, the fastest 5k and 10k, and the latest route. It all comes through your private relay.
// This device only, never in backups or sync. The route is kept as metres from its own middle.
// Where on Earth that middle is gets kept only while 'Show streets' is on, because the street map needs it.
const RUNS = 'planner2027-runs';
const RUN_GAP = 4000;                         // pause between asking for each run's detail, to stay gentle on Garmin
const QUICKEST = { f5: [5000, 750], f10: [10000, 1560] };      // distance, and a time nobody has beaten: anything quicker is a GPS mistake
let runsBusy = false, runsError = '', runsTried = 0, runsShown = 5, runTimer = 0;
const runSkip = new Set();                    // runs that couldn't be read since you opened the planner
let runStore = null;
// Garmin's moving time if you stood still for a minute or more, otherwise its ordinary time. Both are kept. An impossible moving time is ignored
const stood = r => r.moving > 0 && r.secs - r.moving >= 60 && r.metres / r.moving < 7, timeOf = r => stood(r) ? r.moving : r.secs;
function runData() {
  if (!runStore) { try { runStore = JSON.parse(localStorage.getItem(RUNS)); } catch (e) { } if (!Array.isArray(runStore?.runs)) runStore = { runs: [] };
    // v3.03 reads runs another way, so those that couldn't be read get another chance. A copy older than v3.02 is read again in full
    if (runStore.v === 2) { runStore.v = 3; for (const r of runStore.runs) delete r.bad; }
    if (runStore.v !== 3) runStore = { v: 3, runs: runStore.runs.map(({ got, bad, f5, f10, ...r }) => r), at: 0, full: false, route: null, said: {} };
  }
  return runStore;
}
function keepRuns() { try { localStorage.setItem(RUNS, JSON.stringify(runStore)); } catch (e) { runsError = 'This device is out of storage space, so your runs will load again next time.'; } }
const newestFirst = (a, b) => (b.day + b.time).localeCompare(a.day + a.time);
const STREETS = 'planner2027-streets', streets = () => localStorage.getItem(STREETS) === '1';      // off unless you turn it on, on this device
const runsOpen = () => tab === 'fitness' && fitView === 'running' && !document.hidden;

// ---- Asking the relay ----
async function askRuns(path) {
  const r = relay(), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
  const fail = (words, code, status) => Object.assign(new Error(words), { code, status });
  try {
    let res, body;
    try { res = await fetch(r.url + path, { headers: { Authorization: 'Bearer ' + r.pass }, cache: 'no-store', credentials: 'omit', signal: stop.signal }); }
    catch (e) { throw fail(stop.signal.aborted ? 'The relay took too long to answer.' : navigator.onLine ? 'Couldn’t reach the relay. Check your internet, then its address.' : 'You’re offline.'); }
    try { body = /zip/.test(res.headers.get('Content-Type')) ? new Uint8Array(await res.arrayBuffer()) : await res.json(); } catch (e) { throw fail(stop.signal.aborted ? 'The relay took too long to answer.' : 'The relay’s answer couldn’t be read.', 'unreadable'); }
    // An older relay doesn't know about runs. It answers as if you'd asked for steps
    if (body?.error === 'dates' || body?.days) throw fail('Your relay needs its new code. Paste the latest relay/worker.js into Cloudflare and deploy it.', 'old');
    if (!res.ok) {
      if (['busy', 'blocked', 'garmin_key', 'password'].includes(body?.error) && relay()?.url === r.url && relay().pass === r.pass) holdGarmin(relay(), body.error);
      if (body?.error === 'garmin') throw fail('Garmin returned an error (' + (body.garmin ? 'code ' + body.garmin : 'an answer the relay didn’t expect') + '). Try again later.', 'garmin', body.garmin);
      throw fail(GARMIN_WORDS[body?.error] || 'The relay returned an error (' + res.status + ').', body?.error, body?.garmin);
    }
    return body;
  } finally { clearTimeout(timer); }
}

// The first time, this reads every run Garmin has. After that it looks back 4 weeks, for new, changed and deleted runs
async function syncRuns() {
  if (!relay() || runsBusy) return;
  clearTimeout(runTimer);
  runsBusy = true; runsError = ''; runsTried = Date.now(); drawRuns();
  try {
    const d = runData(), to = key(new Date()); let from = d.full ? key(addDays(new Date(), -28)) : ''; const found = new Map(); let withTimes = 0, fresh = !d.full, moving = false;
    const old = new Map(d.runs.map(r => [r.id, r]));
    for (let start = 0, more = true; more; start += 50) {
      const page = await askRuns('/runs?' + (from && 'from=' + from + '&to=' + to + '&') + 'start=' + start);
      if (!Array.isArray(page.runs)) throw new Error('The relay’s answer couldn’t be read.');
      moving = page.moving === true;
      if (moving && !d.moving && from) { from = ''; start = -50; more = true; continue; }      // first time the relay sends moving times: read every run again
      for (const r of page.runs) {
        const was = old.get(r.id), same = was && was.metres === r.metres && was.secs === r.secs;
        const { best5, best10, ...run } = r, keep = same ? { got: was.got, f5: was.f5, f10: was.f10, bad: was.bad } : {};      // a changed run is checked again
        if (believable('f5', best5, r)) { keep.f5 = best5; if (r.metres < 10000) keep.got = true; }
        if (believable('f10', best10, r)) { keep.f10 = best10; if (keep.f5) keep.got = true; }
        if (best5) withTimes++;
        if (!was) fresh = true;
        found.set(r.id, { ...run, ...keep });
      }
      more = page.more === true && start < 20000;
      d.runs = [...new Map([...d.runs, ...found.values()].map(r => [r.id, r])).values()].sort(newestFirst);
      drawRuns();
    }
    if (found.size) d.runs = d.runs.filter(r => found.has(r.id) || r.day < from);        // gone from Garmin. An empty answer never wipes anything
    d.said.list = withTimes + ' of ' + found.size + ' runs';
    if (fresh) await garminRecords(d);
    d.full = true; d.moving = moving; d.at = Date.now();
    keepRuns();
  } catch (e) { runsError = e.message; }
  runsBusy = false; drawRuns();
  if (!runsError) checkSoon(0);
}
// Garmin's own 5k and 10k records. If it won't share them, the sums below still find them
async function garminRecords(d) {
  try {
    const { records } = await askRuns('/records'); let used = 0;
    for (const x of Array.isArray(records) ? records : []) {
      const run = d.runs.find(r => r.id === x.run), f = x.km === 5 ? 'f5' : 'f10';
      if (run && believable(f, x.secs, run)) { run[f] = x.secs; used++; }
    }
    d.said.records = used + ' of ' + (records?.length ?? 0) + ' used';
  } catch (e) {
    if (e.code !== 'garmin' && e.code !== 'unreadable') throw e;
    d.said.records = e.status ? 'code ' + e.status : 'no usable answer';
  }
}
const believable = (f, secs, run) => secs >= QUICKEST[f][1] && secs <= run.secs + 5 && run.metres >= QUICKEST[f][0] * .99;

// When you open the tab or come back to it, and every 5 minutes while it's on screen
function autoRuns() {
  const r = relay(), now = Date.now();
  if (!r || !runsOpen() || runsBusy || !navigator.onLine || r.wait > now) return;
  if (Math.abs(now - Math.max(runData().at, runsTried)) >= GARMIN_EVERY) syncRuns();
  else if (!runsError) checkSoon(0);
}

// ---- One run's watch file: the latest first, for its route, then the quickest runs, so the records appear early ----
function nextRun() {
  const d = runData(), last = d.runs[0], ok = r => !runSkip.has(r.id) && !(r.bad >= 3);
  if (last && (d.route?.id !== last.id || streets() && d.route.at.length && !d.route.mid) && ok(last)) return last;
  return d.runs.filter(r => r.metres >= 5000 && !r.got && ok(r)).sort((a, b) => a.secs / a.metres - b.secs / b.metres)[0];
}
function checkSoon(ms) { if (runTimer) return; runTimer = setTimeout(() => { runTimer = 0; checkRun(); }, ms); }
async function checkRun() {
  const d = runData(), r = nextRun();
  if (!r || runsBusy || !runsOpen() || !relay() || relay().wait > Date.now()) return;
  const map = r === d.runs[0];
  runsBusy = true;
  try {
    if (!window.DecompressionStream) throw new Error('This browser is too old to open your watch’s files. Update your device to see routes.');
    const x = await readFile(await askRuns('/file?id=' + r.id));
    const best = quickest(x, r), { at: route, mid } = map ? routeOf(x) : { at: [] };
    d.said.detail = x.rows.length + ' timings, ' + x.places.length + ' route points' + (best ? '' : ', times not usable (' + Math.round(x.rows.at(-1)?.[2] || 0) + ' of ' + r.metres + ' m, ' + Math.round(x.rows.at(-1)?.[0] || 0) + ' of ' + r.secs + ' s)');
    if (map && (best || route.length)) d.route = { id: r.id, at: route, ...(streets() && mid && { mid }) };      // nothing at all means Garmin isn't ready yet, not that GPS was off
    if (map) d.said.latest = d.said.detail;
    if (best) Object.assign(r, { ...best, ...(r.f5 && { f5: r.f5 }), ...(r.f10 && { f10: r.f10 }), got: true }); else if (r.metres >= 5000 || !route.length) unread(r);
    keepRuns();
  } catch (e) {
    if (e.code === 'unreadable' || e.status === 404) { d.said.detail = e.status ? 'code ' + e.status : e.why || 'an answer that couldn’t be read'; if (map) d.said.latest = d.said.detail; unread(r); keepRuns(); }
    else { runsError = e.message; runsTried = Date.now(); }
  }
  runsBusy = false; drawRuns();
  if (!runsError) checkSoon(RUN_GAP);
}
function unread(r) { runSkip.add(r.id); r.bad = (r.bad || 0) + 1; }      // tried again next time you open the planner, three times at most

// ---- Opening the watch's file. Garmin sends a ZIP with a FIT file inside, the format Garmin watches record in ----
async function readFile(zip) {
  const bad = why => Object.assign(new Error(why), { code: 'unreadable', why });
  if (!(zip instanceof Uint8Array)) throw bad('an answer that isn’t a file');
  try {
    const fit = await unzip(zip);
    if (!fit) throw bad('a file that isn’t from a watch');
    return readFit(fit);
  } catch (e) { throw e.code ? e : bad('a file that couldn’t be opened'); }
}
async function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), isFit = x => x.length > 14 && String.fromCharCode(...x.subarray(8, 12)) === '.FIT';
  if (isFit(b)) return b;                       // not zipped after all
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;      // the ZIP's contents list is at its end
  if (end < 0) throw new Error('not a ZIP');
  for (let n = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); n--;) {
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), name = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
    const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), part = b.subarray(start, start + size);
    if (/\.fit$/i.test(new TextDecoder().decode(b.subarray(at + 46, at + 46 + name)))) {
      const out = how === 0 ? part : new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      if (isFit(out)) return out;
    }
    at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return null;
}
// Takes out only what's needed. rows: [seconds with pauses left out, seconds with them in, metres]. places: where you were
function readFit(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), stop = Math.min(b.length, b[0] + v.getUint32(4, true)), kinds = {}, rows = [], places = [];
  let at = b[0], time = 0, first = null, paused = null, lost = 0;
  while (at < stop) {
    const head = b[at++], short = head & 0x80, id = short ? head >> 5 & 3 : head & 15;
    if (!short && head & 0x40) {                // describes the messages that follow
      const little = b[at + 1] === 0, fields = [];
      const kind = { little, type: v.getUint16(at + 2, little), fields, size: 0 };
      let n = b[at + 4]; at += 5;
      for (; n--; at += 3) { fields.push([b[at], kind.size, b[at + 1]]); kind.size += b[at + 1]; }
      if (head & 0x20) for (n = b[at++]; n--; at += 3) kind.size += b[at + 1];      // extras from Connect IQ apps, skipped
      kinds[id] = kind; continue;
    }
    const kind = kinds[id];
    if (!kind) throw new Error('not a FIT file');
    if (at + kind.size > stop) break;           // cut short
    const get = (field, size, signed) => {
      const f = kind.fields.find(f => f[0] === field && f[2] === size);
      if (!f) return null;
      const p = at + f[1], x = size === 1 ? b[p] : signed ? v.getInt32(p, kind.little) : v.getUint32(p, kind.little);
      return x === (size === 1 ? 0xFF : signed ? 0x7FFFFFFF : 0xFFFFFFFF) ? null : x;      // these mean 'no reading'
    };
    if (short) time += ((head & 31) - (time & 31) + 32) % 32; else time = get(253, 4) ?? time;
    if (kind.type === 21 && get(0, 1) === 0) {  // the watch's timer starting or stopping
      const what = get(1, 1);
      if (what === 0) { first ??= time; if (paused !== null) { lost += time - paused; paused = null; } }
      else if ([1, 4, 8, 9].includes(what)) paused ??= time;
    }
    if (kind.type === 20) {                     // one reading
      first ??= time;
      const far = get(5, 4), lat = get(0, 4, true), lon = get(1, 4, true);
      if (far !== null) rows.push([(paused ?? time) - first - lost, time - first, far / 100]);
      if (lat !== null && lon !== null) places.push({ lat: lat * 180 / 2 ** 31, lon: lon * 180 / 2 ** 31 });
    }
    at += kind.size;
  }
  return { rows, places };
}

// The quickest 5k and 10k anywhere inside a run. Returns null if the file's figures are missing or don't match the run
function quickest({ rows }, run) {
  const near = (a, b) => Math.abs(a - b) <= b * .05;
  let t, d, good = false;
  for (const c of [0, 1]) {                     // pauses left out, if that agrees with the run's time. Otherwise with them in
    t = [0]; d = [0];
    rows.forEach((m, n) => {
      const now = m[c], far = m[2];
      if (now < t.at(-1)) return;
      if (far < d.at(-1)) {                     // one reading too high would hide all those after it, so drop that one. A dip is just skipped
        if (d.length > 1 && far >= d.at(-2) && rows[n + 1]?.[2] < d.at(-1)) { t.pop(); d.pop(); } else return;
      }
      t.push(now); d.push(far);
    });
    if (good = t.length >= 10 && near(d.at(-1), run.metres) && near(t.at(-1), run.secs)) break;
  }
  if (!good) return null;
  const scale = run.metres / d.at(-1), out = {};
  for (const [name, [metres, tooQuick]] of Object.entries(QUICKEST)) {
    const need = metres / scale; let best = Infinity;
    for (let i = 0, j = 1; j < d.length; j++) {
      if (d[j] < need - 1e-6) continue;
      const from = Math.max(0, d[j] - need);
      while (d[i + 1] <= from) i++;             // the start falls between two readings, so share out the time between them
      best = Math.min(best, t[j] - t[i] - (from - d[i]) / (d[i + 1] - d[i]) * (t[i + 1] - t[i]));
    }
    if (best >= tooQuick && best < Infinity) out[name] = Math.round(best);
  }
  return out;
}
// The shape of the route, in metres from its middle. Empty for a treadmill
function routeOf(x) {
  let list = x.places.filter(p => (p.lat || p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
  if (list.length > 700) list = list.filter((p, i) => !(i % Math.ceil(list.length / 600)) || i === list.length - 1);
  if (list.length < 2) return { at: [] };
  const mid = f => (Math.min(...list.map(f)) + Math.max(...list.map(f))) / 2, lat = mid(p => p.lat), lon = mid(p => p.lon), m = 111320;
  return { at: list.map(p => [Math.round((p.lon - lon) * m * Math.cos(lat * Math.PI / 180)), Math.round((lat - p.lat) * m)]), mid: [+lat.toFixed(5), +lon.toFixed(5)] };
}

// ---- Drawing ----
const clock = n => { const h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), sec = String(n % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec; };
const paceOf = (secs, metres) => clock(Math.round(secs / (metres / 1000))) + ' /km';
const kmOf = metres => (metres / 1000).toFixed(2) + ' km';
function runDay(r) { const d = toDate(r.day); return r.day === key(new Date()) ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); }
function runRow(r, big, small) {
  const li = el('li'), what = el('div'), b = el('b', '', big);
  what.append(r.name, el('small', '', runDay(r) + (r.indoor ? ', indoors' : '')));
  b.append(el('small', '', small)); li.append(what, b); return li;
}
// Drawn at the size it's shown, so the line and words stay the same size on a phone and a laptop
function drawRoute(points, metres, mid) {
  const W = Math.round($('runLast').clientWidth) || 320, H = Math.round(Math.min(400, Math.max(260, W * .62))), foot = 34, edge = 30;
  const make = (tag, set, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [a, v] of Object.entries(set)) e.setAttribute(a, v); if (text) e.textContent = text; return e; };
  // Takes the GPS wobble out: each point moves towards its neighbours. The two ends stay put
  let line = points;
  for (let n = 0; n < 2; n++) line = line.map((p, i) => i && i < line.length - 1 ? [0, 1].map(c => (line[i - 1][c] + 2 * p[c] + line[i + 1][c]) / 4) : p);
  const range = c => { const v = line.map(p => p[c]), lo = Math.min(...v), hi = Math.max(...v); return [hi - lo, (hi + lo) / 2]; }, [wide, midX] = range(0), [tall, midY] = range(1);
  const k = Math.min((W - edge * 2) / Math.max(wide, 50), (H - foot - edge * 2) / Math.max(tall, 50)), cx = W / 2, cy = (H - foot) / 2;
  const at = line.map(([x, y]) => [cx + (x - midX) * k, cy + (y - midY) * k]), f = n => n.toFixed(1), xy = p => f(p[0]) + ' ' + f(p[1]);
  // Curves through the halfway points, so corners are rounded
  const way = 'M' + xy(at[0]) + at.slice(1, -1).map((p, i) => 'Q' + xy(p) + ' ' + xy([0, 1].map(c => (p[c] + at[i + 2][c]) / 2))).join('') + 'L' + xy(at.at(-1));
  const svg = make('svg', { id: 'route', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'The shape of your latest run, with north at the top' });
  const square = [10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10].find(n => n * k <= 96) || 10, gap = square * k; let grid = '';
  for (let x = cx % gap; x < W; x += gap) grid += 'M' + f(x) + ' 0V' + (H - foot);
  for (let y = cy % gap; y < H - foot; y += gap) grid += 'M0 ' + f(y) + 'H' + W;
  svg.append(...(mid ? [] : [make('path', { class: 'grid', d: grid })]), make('path', { class: 'halo', d: way }), make('path', { class: 'under', d: way }), make('path', { class: 'way', d: way }));
  // A number at each kilometre, left out where it would cover something
  const busy = [at[0], at.at(-1)], every = [1, 2, 5, 10, 20, 50].find(n => metres / 1000 / n <= 12) || 100, far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  for (let km = every; km * 1000 < metres; km += every) {
    const need = km * 1000 / metres * far.at(-1), i = Math.max(1, far.findIndex(d => d >= need)), part = (need - far[i - 1]) / (far[i] - far[i - 1] || 1), p = [0, 1].map(c => at[i - 1][c] + (at[i][c] - at[i - 1][c]) * part);
    if (busy.some(b => Math.hypot(b[0] - p[0], b[1] - p[1]) < 22)) continue;
    busy.push(p); svg.append(make('circle', { class: 'km', cx: f(p[0]), cy: f(p[1]), r: 9 }), make('text', { class: 'num', x: f(p[0]), y: f(p[1] + 3.7) }, String(km)));
  }
  const pin = (x, y, end) => [make('circle', { class: end ? 'finish' : 'start', cx: f(x), cy: f(y), r: 8 }), make('path', { class: 'mark', d: end ? 'M' + f(x - 2.8) + ' ' + f(y - 2.8) + 'h5.6v5.6h-5.6z' : 'M' + f(x - 2.2) + ' ' + f(y - 3.8) + 'l6 3.8l-6 3.8z' })];
  const y = H - foot / 2;
  svg.append(...pin(...at.at(-1), true), ...pin(...at[0], false), make('path', { class: 'rule', d: 'M0 ' + (H - foot) + 'H' + W }),
    ...pin(20, y, false), make('text', { x: 34, y: y + 4.5 }, 'Start'), ...pin(84, y, true), make('text', { x: 98, y: y + 4.5 }, 'Finish'),
    ...(mid ? [make('path', { class: 'bar', d: 'M' + f(W - 14 - gap) + ' ' + (y - 4) + 'v5H' + (W - 14) + 'v-5' })] : []),
    make('text', { x: f(mid ? W - 22 - gap : W - 14), y: y + 4.5, 'text-anchor': 'end' }, (mid ? '' : 'Squares are ') + (square >= 1000 ? square / 1000 + ' km' : square + ' m')),
    make('path', { class: 'north', d: 'M' + (W - 20) + ' 12l5 12l-5 -3l-5 3z' }), make('text', { class: 'n', x: W - 20, y: 37, 'text-anchor': 'middle' }, 'N'));
  const box = el('div'); box.id = 'routeMap';
  if (mid) box.append(...streetMap(mid, k, cx - midX * k, cy - midY * k, W, H - foot, H));
  box.append(svg); return box;
}
// The street map behind the route: square pictures from OpenStreetMap, turned dark by style.css. mid is the place at ox, oy, and k is pixels per metre
function streetMap([lat, lon], k, ox, oy, W, tall, H) {
  const rad = lat * Math.PI / 180, round = 40075017 * Math.cos(rad) * k, zoom = Math.max(1, Math.min(19, Math.round(Math.log2(round / 220)))), count = 2 ** zoom, size = round / count;
  const X = (lon + 180) / 360 * count, Y = (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * count, tiles = el('div'), credit = el('a', '', '© OpenStreetMap contributors');
  tiles.className = 'tiles'; tiles.style.height = tall / H * 100 + '%';
  for (let x = Math.floor(X - ox / size); ox + (x - X) * size < W; x++) for (let y = Math.max(0, Math.floor(Y - oy / size)); y < count && oy + (y - Y) * size < tall; y++) {
    const img = el('img'); img.alt = ''; img.draggable = false; img.decoding = 'async';
    img.referrerPolicy = 'strict-origin';       // OpenStreetMap's rules: it must be told which website is asking
    img.onerror = () => { img.remove(); if (!tiles.children.length) credit.textContent = 'Streets couldn’t load. © OpenStreetMap contributors'; };
    Object.assign(img.style, { left: (ox + (x - X) * size) / W * 100 + '%', top: (oy + (y - Y) * size) / tall * 100 + '%', width: (size + .6) / W * 100 + '%', height: (size + .6) / tall * 100 + '%' });
    img.src = 'https://tile.openstreetmap.org/' + zoom + '/' + (x % count + count) % count + '/' + y + '.png'; tiles.append(img);
  }
  credit.href = 'https://www.openstreetmap.org/copyright'; credit.target = '_blank'; credit.rel = 'noopener'; credit.className = 'credit'; credit.style.bottom = (H - tall) / H * 100 + '%';
  return [tiles, credit];
}
// The same drawing is kept until something changes, so the streets don't flicker or load again
let mapKept = null, mapFor = '';
function routeMap(route, metres) {
  const now = [route.id, route.at.length, route.mid, metres, $('runLast').clientWidth].join();
  if (now !== mapFor || !mapKept) { mapKept = drawRoute(route.at, metres, streets() ? route.mid : null); mapFor = now; }
  return mapKept;
}
function setStreets(on) {
  const d = runData();
  try { on ? localStorage.setItem(STREETS, '1') : localStorage.removeItem(STREETS); } catch (e) { runsError = 'This device is out of storage space.'; }
  if (!on && d.route) { delete d.route.mid; keepRuns(); }      // forget where it was
  mapFor = ''; drawRuns();
  if (on) { runsError = ''; runSkip.delete(d.runs[0]?.id); if (d.runs[0]) delete d.runs[0].bad; clearTimeout(runTimer); runTimer = 0; checkSoon(0); }
}
function drawRuns() {
  const on = fitView === 'running', box = $('running');
  box.hidden = !on;
  if (!on || tab !== 'fitness') return;
  const d = runData(), r = relay(), last = d.runs[0];
  $('runsGo').textContent = r ? 'Refresh now' : 'Connect Garmin'; $('runsGo').disabled = runsBusy && !d.at;
  $('runBest').hidden = $('runHistory').hidden = $('runMonths').hidden = !last;
  const when = d.at ? 'Last updated ' + garminTime(d.at) + '.' : '', later = r?.wait > Date.now() ? ' Next automatic try at ' + garminTime(r.wait) + '.' : '';
  $('runsNote').textContent = !r ? 'Connect Garmin to see your runs here.' : runsError ? runsError + ' ' + when + later : !d.full ? (runsBusy ? 'Getting your runs from Garmin…' + (last ? ' ' + d.runs.length + ' so far.' : '') : later.trim()) : (last ? '' : 'Garmin has no runs yet. ') + when + later + (last && !d.moving ? ' To leave long stops out of your times, paste the latest relay/worker.js into Cloudflare and deploy it.' : '');
  const top = $('runLast');
  if (!last) { top.replaceChildren(); $('streetsBox').hidden = true; return; }

  const stats = el('dl'); stats.id = 'runStats';
  const stat = (name, value) => { const x = el('div'); x.append(el('dt', '', name), el('dd', '', value)); stats.append(x); };
  stat('Distance', kmOf(last.metres)); stat(stood(last) ? 'Moving time' : 'Time', clock(timeOf(last))); stat('Pace', paceOf(timeOf(last), last.metres));
  if (last.heart) stat('Heart rate', last.heart + ' bpm');
  if (last.climb) stat('Climb', last.climb + ' m');
  const route = d.route?.id === last.id ? d.route.at : null, want = streets();
  $('streetsBox').hidden = !route?.length; $('streets').checked = want;
  $('streetsNote').textContent = want ? d.route?.mid ? 'OpenStreetMap can see roughly where you ran. Turn this off to stop that.' : runSkip.has(last.id) || runsError ? 'The streets couldn’t load. Try turning this off and on again.' : r ? 'Getting the streets…' : 'Connect Garmin to get the streets.' : 'If you turn this on, OpenStreetMap can see roughly where you ran.';
  top.replaceChildren(el('b', '', last.name), el('p', '', runDay(last) + ' at ' + last.time + (last.indoor ? ', indoors' : '')), stats,
    route?.length ? routeMap(d.route, last.metres) : el('p', 'empty', route ? 'This run has no route, because GPS was off.' : runSkip.has(last.id) || last.bad >= 3 ? 'Garmin’s route for this run couldn’t be read. It sent ' + (d.said.latest || 'nothing') + '.' : runsError ? 'The route hasn’t loaded yet.' : 'Getting the route…'));

  const long = d.runs.filter(x => x.metres >= 5000), unread = long.filter(x => !x.got && (runSkip.has(x.id) || x.bad >= 3)).length, left = long.filter(x => !x.got).length - unread;
  for (const [id, f, metres] of [['best5', 'f5', 5000], ['best10', 'f10', 10000]]) {
    const list = d.runs.filter(x => x[f]).sort((a, b) => a[f] - b[f]).slice(0, 3), waiting = d.runs.some(x => x.metres >= metres && !x.got);
    $(id).replaceChildren(...(list.length ? list.map(x => runRow(x, clock(x[f]), paceOf(x[f], metres))) : [el('li', 'empty', waiting ? 'Not worked out yet.' : 'No run of ' + metres / 1000 + ' km yet.')]));
  }
  $('bestLong').replaceChildren(...[...d.runs].sort((a, b) => b.metres - a.metres).slice(0, 3).map(x => runRow(x, kmOf(x.metres), clock(timeOf(x)))));
  $('bestNote').textContent = [left ? 'Checked ' + (long.length - left) + ' of ' + long.length + ' longer runs, so the fastest times may still change. This carries on while this tab is open.' : '', unread ? plural(unread, 'run') + ' couldn’t be read, so ' + (unread === 1 ? 'it isn’t' : 'they aren’t') + ' in the fastest times.' : ''].filter(Boolean).join(' ');
  $('runsSaid').textContent = 'What Garmin sent, for fixing problems. Fastest times: ' + (d.said.list || 'not asked yet') + '. Records: ' + (d.said.records || 'not asked yet') + '. Last run checked: ' + (d.said.detail || 'none yet') + '. Latest run: ' + clock(last.secs) + ' in full, ' + (last.moving ? clock(last.moving) + ' moving' : 'no moving time sent') + '.';
  const now = new Date();
  chart('monthChart', Array.from({ length: 12 }, (_, i) => {
    const m = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1), mine = d.runs.filter(x => x.day.startsWith(key(m).slice(0, 7))), km = mine.reduce((n, x) => n + x.metres, 0) / 1000;
    return { label: m.toLocaleDateString('en-GB', { month: 'short' }).slice(0, 3), name: m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) + ', ' + plural(mine.length, 'run'), values: [km], text: km.toFixed(1) + ' km' };
  }), { empty: 'No runs in the last 12 months.' });
  $('runRows').replaceChildren(...d.runs.slice(0, runsShown).map(x => runRow(x, kmOf(x.metres), clock(timeOf(x)) + ' · ' + paceOf(timeOf(x), x.metres))));
  $('runsMore').parentNode.hidden = d.runs.length <= runsShown;
}
