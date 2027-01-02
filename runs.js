// ---------- RUNNING: YOUR RUNS FROM GARMIN. v3.01 ----------
// The list of runs, the fastest 5k and 10k, and the latest route. It all comes through your private relay.
// This device only, never in backups or sync. The route is kept as metres from its own middle, not as a place on Earth.
const RUNS = 'planner2027-runs';
const RUN_GAP = 4000;                         // pause between asking for each run's detail, to stay gentle on Garmin
const QUICKEST = { f5: [5000, 750], f10: [10000, 1560] };      // distance, and a time nobody has beaten: anything quicker is a GPS mistake
let runsBusy = false, runsError = '', runsTried = 0, runsShown = 5, runTimer = 0;
const runSkip = new Set();                    // runs that couldn't be read since you opened the planner
let runStore = null;
function runData() {
  if (!runStore) { try { runStore = JSON.parse(localStorage.getItem(RUNS)); } catch (e) { } if (!Array.isArray(runStore?.runs)) runStore = { runs: [], at: 0, full: false, route: null }; }
  return runStore;
}
function keepRuns() { try { localStorage.setItem(RUNS, JSON.stringify(runStore)); } catch (e) { runsError = 'This device is out of storage space, so your runs will load again next time.'; } }
const newestFirst = (a, b) => (b.day + b.time).localeCompare(a.day + a.time);
const runsOpen = () => tab === 'fitness' && fitView === 'running' && !document.hidden;

// ---- Asking the relay ----
async function askRuns(path) {
  const r = relay(), stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
  const fail = (words, code, status) => Object.assign(new Error(words), { code, status });
  try {
    let res, body;
    try { res = await fetch(r.url + path, { headers: { Authorization: 'Bearer ' + r.pass }, cache: 'no-store', credentials: 'omit', signal: stop.signal }); }
    catch (e) { throw fail(stop.signal.aborted ? 'The relay took too long to answer.' : navigator.onLine ? 'Couldn’t reach the relay. Check your internet, then its address.' : 'You’re offline.'); }
    try { body = await res.json(); } catch (e) { throw fail(stop.signal.aborted ? 'The relay took too long to answer.' : 'The relay’s answer couldn’t be read.', 'unreadable'); }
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
    const d = runData(), to = key(new Date()), from = d.full ? key(addDays(new Date(), -28)) : '', found = new Map();
    const old = new Map(d.runs.map(r => [r.id, r]));
    for (let start = 0, more = true; more; start += 50) {
      const page = await askRuns('/runs?' + (from && 'from=' + from + '&to=' + to + '&') + 'start=' + start);
      if (!Array.isArray(page.runs)) throw new Error('The relay’s answer couldn’t be read.');
      for (const r of page.runs) {
        const was = old.get(r.id), same = was && was.metres === r.metres && was.secs === r.secs;
        found.set(r.id, same ? { ...r, got: was.got, f5: was.f5, f10: was.f10, bad: was.bad } : r);      // a changed run is checked again
      }
      more = page.more === true && start < 20000;
      d.runs = [...new Map([...d.runs, ...found.values()].map(r => [r.id, r])).values()].sort(newestFirst);
      drawRuns();
    }
    if (found.size) d.runs = d.runs.filter(r => found.has(r.id) || r.day < from);        // gone from Garmin. An empty answer never wipes anything
    d.full = true; d.at = Date.now();
    keepRuns();
  } catch (e) { runsError = e.message; }
  runsBusy = false; drawRuns();
  if (!runsError) checkSoon(0);
}
// When you open the tab or come back to it, and every 5 minutes while it's on screen
function autoRuns() {
  const r = relay(), now = Date.now();
  if (!r || !runsOpen() || runsBusy || !navigator.onLine || r.wait > now) return;
  if (Math.abs(now - Math.max(runData().at, runsTried)) >= GARMIN_EVERY) syncRuns();
  else if (!runsError) checkSoon(0);
}

// ---- One run's detail: the latest first, for its route, then the quickest runs, so the records appear early ----
function nextRun() {
  const d = runData(), last = d.runs[0], ok = r => !runSkip.has(r.id) && !(r.bad >= 3);
  if (last && d.route?.id !== last.id && ok(last)) return last;
  return d.runs.filter(r => r.metres >= 5000 && !r.got && ok(r)).sort((a, b) => a.secs / a.metres - b.secs / b.metres)[0];
}
function checkSoon(ms) { if (runTimer) return; runTimer = setTimeout(() => { runTimer = 0; checkRun(); }, ms); }
async function checkRun() {
  const d = runData(), r = nextRun();
  if (!r || runsBusy || !runsOpen() || !relay() || relay().wait > Date.now()) return;
  const map = r === d.runs[0];
  runsBusy = true;
  try {
    const x = await askRuns('/run?id=' + r.id + (map ? '&map=1' : ''));
    const best = quickest(x, r), route = map ? routeOf(x) : [];
    if (map && (best || route.length)) d.route = { id: r.id, at: route };      // nothing at all means Garmin isn't ready yet, not that GPS was off
    if (best) Object.assign(r, best, { got: true }); else if (r.metres >= 5000 || !route.length) unread(r);
    keepRuns();
  } catch (e) {
    if (e.code === 'unreadable' || e.status === 404) { unread(r); keepRuns(); }
    else { runsError = e.message; runsTried = Date.now(); }
  }
  runsBusy = false; drawRuns();
  if (!runsError) checkSoon(RUN_GAP);
}
function unread(r) { runSkip.add(r.id); r.bad = (r.bad || 0) + 1; }      // tried again next time you open the planner, three times at most

// The quickest 5k and 10k anywhere inside a run. Returns null if Garmin's figures are missing or don't match the run
function quickest(x, run) {
  const at = name => x?.metricDescriptors?.find(m => m.key === name)?.metricsIndex, ti = at('sumDuration'), di = at('sumDistance');
  if (ti === undefined || di === undefined || !Array.isArray(x.activityDetailMetrics)) return null;
  const t = [0], d = [0];
  for (const { metrics: m } of x.activityDetailMetrics) if (Number.isFinite(m?.[ti]) && Number.isFinite(m[di]) && m[ti] >= t.at(-1) && m[di] >= d.at(-1)) { t.push(m[ti]); d.push(m[di]); }
  const near = (a, b) => Math.abs(a - b) <= b * .05;
  if (t.length < 10 || !near(d.at(-1), run.metres) || !near(t.at(-1), run.secs)) return null;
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
  const list = (x?.geoPolylineDTO?.polyline || []).filter(p => Number.isFinite(p?.lat) && Number.isFinite(p.lon) && (p.lat || p.lon) && p.valid !== false);
  if (list.length < 2) return [];
  const mid = f => (Math.min(...list.map(f)) + Math.max(...list.map(f))) / 2, lat = mid(p => p.lat), lon = mid(p => p.lon), m = 111320;
  return list.map(p => [Math.round((p.lon - lon) * m * Math.cos(lat * Math.PI / 180)), Math.round((lat - p.lat) * m)]);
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
function drawRoute(points) {
  const W = 320, H = 220, xs = points.map(p => p[0]), ys = points.map(p => p[1]), span = a => Math.max(...a) - Math.min(...a), mid = a => (Math.max(...a) + Math.min(...a)) / 2;
  const k = Math.min((W - 40) / Math.max(span(xs), 50), (H - 64) / Math.max(span(ys), 50)), put = ([x, y]) => [W / 2 + (x - mid(xs)) * k, H / 2 - 10 + (y - mid(ys)) * k].map(n => n.toFixed(1));
  const make = (tag, set, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [a, v] of Object.entries(set)) e.setAttribute(a, v); if (text) e.textContent = text; return e; };
  const svg = make('svg', { id: 'route', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'The shape of your latest run, with north at the top' });
  const [sx, sy] = put(points[0]), [fx, fy] = put(points.at(-1)), bar = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10].find(n => n * k <= 90) || 10, y = H - 14;
  svg.append(make('path', { d: 'M' + points.map(p => put(p).join(' ')).join('L') }),
    make('rect', { class: 'finish', x: fx - 7, y: fy - 7, width: 14, height: 14, rx: 2 }), make('circle', { class: 'start', cx: sx, cy: sy, r: 4.5 }),
    make('circle', { class: 'start', cx: 18, cy: y - 4, r: 4.5 }), make('text', { x: 28, y }, 'Start'),
    make('rect', { class: 'finish', x: 62, y: y - 10, width: 12, height: 12, rx: 2 }), make('text', { x: 79, y }, 'Finish'),
    make('path', { class: 'bar', d: 'M' + (W - 14 - bar * k).toFixed(1) + ' ' + (y - 8) + 'v5H' + (W - 14) + 'v-5' }), make('text', { x: W - 20 - bar * k, y, 'text-anchor': 'end' }, bar >= 1000 ? bar / 1000 + ' km' : bar + ' m'));
  return svg;
}
function drawRuns() {
  const on = fitView === 'running', box = $('running');
  box.hidden = !on;
  if (!on || tab !== 'fitness') return;
  const d = runData(), r = relay(), last = d.runs[0];
  $('runsGo').textContent = r ? 'Refresh now' : 'Connect Garmin'; $('runsGo').disabled = runsBusy && !d.at;
  $('runBest').hidden = $('runHistory').hidden = !last;
  const when = d.at ? 'Last updated ' + garminTime(d.at) + '.' : '', later = r?.wait > Date.now() ? ' Next automatic try at ' + garminTime(r.wait) + '.' : '';
  $('runsNote').textContent = !r ? 'Connect Garmin to see your runs here.' : runsError ? runsError + ' ' + when + later : !d.full ? (runsBusy ? 'Getting your runs from Garmin…' + (last ? ' ' + d.runs.length + ' so far.' : '') : later.trim()) : (last ? '' : 'Garmin has no runs yet. ') + when + later;
  const top = $('runLast');
  if (!last) { top.replaceChildren(); return; }

  const stats = el('dl'); stats.id = 'runStats';
  const stat = (name, value) => { const x = el('div'); x.append(el('dt', '', name), el('dd', '', value)); stats.append(x); };
  stat('Distance', kmOf(last.metres)); stat('Time', clock(last.secs)); stat('Pace', paceOf(last.secs, last.metres));
  if (last.heart) stat('Heart rate', last.heart + ' bpm');
  if (last.climb) stat('Climb', last.climb + ' m');
  const route = d.route?.id === last.id ? d.route.at : null;
  top.replaceChildren(el('b', '', last.name), el('p', '', runDay(last) + ' at ' + last.time + (last.indoor ? ', indoors' : '')), stats,
    route?.length ? drawRoute(route) : el('p', 'empty', route ? 'This run has no route, because GPS was off.' : runSkip.has(last.id) || last.bad >= 3 ? 'Garmin’s route for this run couldn’t be read.' : runsError ? 'The route hasn’t loaded yet.' : 'Getting the route…'));

  const long = d.runs.filter(x => x.metres >= 5000), unread = long.filter(x => !x.got && (runSkip.has(x.id) || x.bad >= 3)).length, left = long.filter(x => !x.got).length - unread;
  for (const [id, f, metres] of [['best5', 'f5', 5000], ['best10', 'f10', 10000]]) {
    const list = d.runs.filter(x => x[f]).sort((a, b) => a[f] - b[f]).slice(0, 3), waiting = d.runs.some(x => x.metres >= metres && !x.got);
    $(id).replaceChildren(...(list.length ? list.map(x => runRow(x, clock(x[f]), paceOf(x[f], metres))) : [el('li', 'empty', waiting ? 'Not worked out yet.' : 'No run of ' + metres / 1000 + ' km yet.')]));
  }
  $('bestLong').replaceChildren(...[...d.runs].sort((a, b) => b.metres - a.metres).slice(0, 3).map(x => runRow(x, kmOf(x.metres), clock(x.secs))));
  $('bestNote').textContent = [left ? 'Checked ' + (long.length - left) + ' of ' + long.length + ' longer runs, so the fastest times may still change. This carries on while this tab is open.' : '', unread ? plural(unread, 'run') + ' couldn’t be read, so ' + (unread === 1 ? 'it isn’t' : 'they aren’t') + ' in the fastest times.' : ''].filter(Boolean).join(' ');
  $('runRows').replaceChildren(...d.runs.slice(0, runsShown).map(x => runRow(x, kmOf(x.metres), clock(x.secs) + ' · ' + paceOf(x.secs, x.metres))));
  $('runsMore').parentNode.hidden = d.runs.length <= runsShown;
}
