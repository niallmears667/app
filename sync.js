// ---------- SYNC BETWEEN YOUR DEVICES, THROUGH FIREBASE. v3.04 ----------
// Your planner always lives on this device first, so it works offline. Once you sign in:
//   1. The planner is treated as small records: one per day, to-do, event, goal and so on.
//   2. Each change goes into a queue ("outbox") on this device, with the time you made it.
//   3. When you're online, the queue is sent. Each box in a record is merged separately, and the
//      newest edit to that box wins. Water is added up, so two devices never overwrite each other.
// Nothing here is secret. Your Firebase details are typed in and kept on this device.
const SETUP = 'planner2027-firebase';    // your Firebase project's details
const LINK = 'planner2027-sync';         // which account this device syncs with, and how far it has got
const OUTBOX = 'planner2027-outbox';     // changes waiting to be sent
const BEFORE = 'planner2027-before-sync';// a full copy of this device from just before its first sync
const NOTES = 'planner2027-sync-notes';  // entries that differed between devices at the first sync
const readKey = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const writeKey = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const linked = () => !!readKey(LINK)?.uid;

// ---- 1. The planner as records ----
// "body" (weight, BMI, body fat) was removed from the app in January 2027. Saved readings are still kept, synced and backed up, just not shown
const goodBody = b => /^\d{4}-\d\d-\d\d$/.test(b.date) && ['kg', 'bmi', 'fat'].every(f => b[f] === undefined || b[f] === null || Number.isFinite(b[f]));
const LISTS = { todo: 'todos', event: 'events', goal: 'goals', habit: 'habits', book: 'books', quarter: 'quarterGoals', exercise: 'exercises', workout: 'workouts', body: 'body' };
const INSIDE = { quarter: 'log', workout: 'sets' };      // entries that hold a list of their own
const KINDS = 3;                          // goes up when a new kind of entry is added, so each device looks again for any it skipped
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const sameValue = (a, b) => canon(a ?? null) === canon(b ?? null);
const isBlank = v => v === undefined || v === null || v === '';
const drop = (list, x) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); };
const keep = (list, x) => { if (!list.includes(x)) list.push(x); };

function dayFields(v = {}) {
  const f = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'g') { for (const [n, y] of Object.entries(x || {})) if (!isBlank(y)) f['g.' + n] = y; }
    else if (k === 'habits') { for (const [n, y] of Object.entries(x || {})) if (!isBlank(y)) f['h.' + n] = y; }
    else if (k === 'top') (x || []).forEach((t, i) => { if (t?.text) f['top.' + i] = { text: t.text, done: !!t.done }; });
    else if (!isBlank(x)) f[k] = x;
  }
  return f;
}
function itemFields(kind, x) {
  const f = {};
  for (const [k, v] of Object.entries(x)) if (k !== 'id' && k !== INSIDE[kind] && v !== undefined && v !== null) f[k] = v;
  if (kind === 'quarter') for (const e of x.log) f['log.' + e.id] = { date: e.date, value: e.value, n: e.n || 0 };
  if (kind === 'workout') for (const e of x.sets) f['sets.' + e.id] = { x: e.x, kg: e.kg ?? null, reps: e.reps, n: e.n || 0 };
  return f;
}
const monthFields = v => Object.fromEntries(Object.entries(v || {}).filter(([, x]) => !isBlank(x)));
const splitId = id => { const i = id.indexOf('_'); return i < 0 ? [id, ''] : [id.slice(0, i), id.slice(i + 1)]; };

// Everything that syncs, as { 'day_2027-01-05': { km: '5' }, 'todo_abc': { text: 'Milk' } }.
// The colour theme and the backup date stay separate on each device
function flatten(state) {
  const out = new Map(), add = (id, f) => { if (Object.keys(f).length) out.set(id, f); };
  for (const [k, v] of Object.entries(state.days)) if (/^\d{4}-\d\d-\d\d$/.test(k)) add('day_' + k, dayFields(v));
  for (const block of ['money', 'balance']) for (const [k, v] of Object.entries(state[block] || {})) if (/^\d{4}-\d\d$/.test(k)) add(block + '_' + k, monthFields(v));
  if (state.sheet) add('sheet', { client: state.sheet.client, id: state.sheet.id });
  for (const [kind, list] of Object.entries(LISTS)) for (const x of state[list]) out.set(kind + '_' + x.id, itemFields(kind, x));
  return out;
}
// What changed between two of those, field by field. null means removed
function diff(a, b) {
  const out = new Map();
  for (const [id, f] of b) {
    const was = a.get(id) || {}, c = {};
    for (const k of Object.keys(f)) if (!sameValue(f[k], was[k])) c[k] = f[k];
    for (const k of Object.keys(was)) if (!(k in f)) c[k] = null;
    if (Object.keys(c).length) out.set(id, c);
  }
  for (const [id, f] of a) if (!b.has(id)) out.set(id, LISTS[splitId(id)[0]] ? { _del: true } : Object.fromEntries(Object.keys(f).map(k => [k, null])));
  return out;
}
// Writes one record into the planner. Existing entries are changed in place, so an open pop-up keeps working.
// fields = null removes the entry
function put(id, fields) {
  const [kind, k] = splitId(id);
  if (kind === 'day') {
    const v = s.days[k] ||= {}, was = dayFields(v);
    const set = (f, x) => {
      const [group, name] = f.startsWith('g.') ? ['g', f.slice(2)] : f.startsWith('h.') ? ['habits', f.slice(2)] : ['', f];
      if (f.startsWith('top.')) { (v.top ||= [{ text: '' }, { text: '' }, { text: '' }])[+f.slice(4)] = x ? { ...x } : { text: '' }; return; }
      if (!group) { if (x === null) delete v[name]; else v[name] = x; return; }
      if (x !== null) (v[group] ||= {})[name] = x;
      else if (v[group]) { delete v[group][name]; if (!Object.keys(v[group]).length) delete v[group]; }
    };
    for (const f of Object.keys(was)) if (!(f in (fields || {}))) set(f, null);
    for (const [f, x] of Object.entries(fields || {})) if (!sameValue(was[f], x)) set(f, x);
  } else if (kind === 'money' || kind === 'balance') s[kind][k] = { ...fields };
  else if (kind === 'sheet') { if (fields?.client && fields.id) s.sheet = { client: fields.client, id: fields.id }; else delete s.sheet; }
  else if (LISTS[kind]) {
    const list = s[LISTS[kind]]; let x = list.find(y => y.id === k);
    if (!fields) { if (x) drop(list, x); return; }
    const plain = {}, log = [], inside = INSIDE[kind], start = inside + '.';
    for (const [f, v] of Object.entries(fields)) if (inside && f.startsWith(start)) log.push({ id: f.slice(start.length), ...v }); else plain[f] = v;
    const whole = kind === 'quarter' ? goodGoal({ ...plain, log }) : kind === 'workout' ? goodWorkout({ ...plain, sets: log }) : kind === 'body' ? goodBody(plain) : typeof (kind === 'habit' || kind === 'exercise' ? plain.name : plain.text) === 'string' && (kind !== 'event' && kind !== 'book' || !!plain.date);
    if (!whole) return;                 // part of an entry only: never show it half-finished
    if (!x) list.push(x = { id: k });
    for (const f of Object.keys(x)) if (f !== 'id' && f !== inside && !(f in plain)) delete x[f];
    Object.assign(x, plain);
    if (inside) {
      const old = new Map((x[inside] || []).map(e => [e.id, e]));
      x[inside] = log.map(e => old.has(e.id) ? Object.assign(old.get(e.id), e) : e).sort((a, b) => (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1));
    }
    list.sort((a, b) => (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1));
  }
}
function fieldsNow(id) {
  const [kind, k] = splitId(id);
  if (kind === 'day') return dayFields(s.days[k]);
  if (kind === 'sheet') return s.sheet ? { ...s.sheet } : {};
  if (!LISTS[kind]) return monthFields(s[kind]?.[k]);
  const x = s[LISTS[kind]].find(y => y.id === k);
  return x ? itemFields(kind, x) : {};
}

// ---- 2. Names for entries ----
// Every entry needs a permanent id. New ones get a random id. Entries from before syncing get one worked out
// from their contents, so the same to-do on two devices gets the same id and isn't doubled
const randomId = () => 'n-' + [...crypto.getRandomValues(new Uint8Array(10))].map(x => x.toString(36).padStart(2, '0')).join('');
function hash(text) {
  const one = seed => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  return 'c-' + one(1) + one(2);
}
const low = x => String(x ?? '').trim().toLowerCase();
const KEYS = {
  todo: x => [low(x.text), x.date || '', x.time || ''], event: x => [low(x.text), x.date || '', x.time || ''], goal: x => [low(x.text)], habit: x => [low(x.name)],
  book: x => [low(x.text), x.date], exercise: x => [low(x.name)], workout: x => [x.date, x.start], body: x => [x.date, x.time || ''], quarter: x => [x.q, low(x.name), x.type, x.mode, x.better]
};
const entryKey = (kind, x) => JSON.stringify([kind, ...KEYS[kind](x)]);
let lastN = 0;
const nextN = () => lastN = Math.max(Date.now(), lastN + 1);
function nameNew(state) {
  for (const [kind, list] of Object.entries(LISTS)) for (const x of state[list]) {
    x.id ||= randomId(); x.n ??= nextN();
    if (kind === 'quarter') for (const e of x.log) { e.id ||= x.type === 'yesno' ? 'done' : randomId(); e.n ??= nextN(); }
    if (kind === 'workout') for (const e of x.sets) { e.id ||= randomId(); e.n ??= nextN(); }
  }
}
// "known" holds entries that already have ids, from the cloud or from this planner. Matching ones share the id
function nameOld(state, known) {
  const swaps = {};
  for (const [kind, list] of Object.entries(LISTS)) {
    const fixed = x => typeof x.id === 'string' && /^[cn]-[a-z0-9]+$/.test(x.id);
    const used = new Set(state[list].filter(fixed).map(x => x.id)), pool = new Map();
    for (const x of known[kind] || []) { const k = entryKey(kind, x); pool.set(k, [...(pool.get(k) || []), x]); }
    state[list].forEach((x, i) => {
      x.n ??= i;
      let match = (known[kind] || []).find(y => y.id === x.id);
      if (!fixed(x)) {
        const k = entryKey(kind, x), old = x.id;
        match = (pool.get(k) || []).find(y => !used.has(y.id));
        x.id = match?.id;
        for (let n = 0; !x.id; n++) { const h = hash(k + n); if (!used.has(h)) x.id = h; }
        if (kind === 'habit' && old) swaps[old] = x.id;
      }
      used.add(x.id);
      if (kind !== 'quarter') return;
      const taken = new Set(x.log.map(e => e.id).filter(Boolean));
      x.log.forEach((e, j) => {
        e.n ??= j;
        if (e.id) return;
        e.id = x.type === 'yesno' ? 'done' : match?.log.find(y => y.date === e.date && y.value === e.value && !taken.has(y.id))?.id;
        for (let n = 0; !e.id; n++) { const h = hash(JSON.stringify([x.id, e.date, e.value, n])); if (!taken.has(h)) e.id = h; }
        taken.add(e.id);
      });
    });
  }
  for (const v of Object.values(state.days)) {
    if (v.habits) { const h = {}; for (const [k, on] of Object.entries(v.habits)) h[swaps[k] || k] = h[swaps[k] || k] || on; v.habits = h; }
    if (v.water !== undefined) { v.litres = litres(v); delete v.water; }      // old glasses become litres
  }
}
const knownHere = () => Object.fromEntries(Object.entries(LISTS).map(([kind, list]) => [kind, s[list].map(x => ({ ...x, log: [...(x.log || [])] }))]));
function knownCloud(docs) {
  const out = {};
  for (const { id, doc } of docs) {
    const [kind, k] = splitId(id), f = LISTS[kind] && alive(doc) && view(doc);
    if (f) (out[kind] ||= []).push({ ...f, id: k, log: Object.entries(f).filter(([n]) => n.startsWith('log.')).map(([n, v]) => ({ id: n.slice(4), ...v })) });
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1));
  return out;
}

// ---- 3. Merging ----
// A record in the cloud: v = values, t = when each was edited, b = the last batch received from each device,
// ver = how many times it has changed. An entry is deleted if nothing in it was edited after the deletion
const alive = d => !(d.v._del && !Object.entries(d.t).some(([f, t]) => f !== '_del' && t > d.t._del));
const view = d => Object.fromEntries(Object.entries(d.v).filter(([f, v]) => f !== '_del' && v !== null));
const biggest = f => f === 'litres' || f.startsWith('g.');
const ticked = f => f === 'done' || f === 'off' || f === 'gym' || f.startsWith('h.') || f === 'g.gym';
// batch = { ops, seq }. An op is { v, t } (set), { inc, t } (add, for water) or { v, first } (from a device's first sync)
function merge(remote, batch, device, notes) {
  const d = { v: { ...remote?.v }, t: { ...remote?.t }, b: { ...remote?.b }, ver: remote?.ver || 0 };
  if (batch.seq && (d.b[device] || 0) >= batch.seq) return d;      // already received: never add water twice
  if (batch.seq) d.b[device] = batch.seq;
  const gone = remote && !alive(d), note = (f, kept, other) => notes?.push({ field: f, kept, other });
  const tops = [];
  for (const [f, op] of Object.entries(batch.ops)) {
    const rv = d.v[f] ?? null, rt = d.t[f] || 0;
    if (op.inc !== undefined) { d.v[f] = Math.max((+rv || 0) + op.inc, 0); d.t[f] = Math.max(rt, op.t); }
    else if (!op.first) { if (op.t >= rt) { d.v[f] = op.v; d.t[f] = op.t; } }
    else if (gone) continue;
    else if (f.startsWith('top.')) tops.push([f, op.v]);
    else if (rv === null) { if (!rt) { d.v[f] = op.v; d.t[f] = 1; } }
    else if (sameValue(rv, op.v) || String(rv) === String(op.v)) continue;
    else if (ticked(f)) d.v[f] = !!(rv || op.v);
    else if (biggest(f)) { d.v[f] = Math.max(+rv || 0, +op.v || 0); if (f === 'litres') note(f, d.v[f], Math.min(+rv || 0, +op.v || 0)); }
    else if (f !== 'n' && f !== 'got') note(f, rv, op.v);
  }
  // Top 3: keep both devices' lines while there's room
  for (const [f, mine] of tops) {
    const slots = ['top.0', 'top.1', 'top.2'], twin = slots.find(x => d.v[x]?.text === mine.text), free = [f, ...slots].find(x => !d.v[x]);
    if (twin) { if (mine.done && !d.v[twin].done) d.v[twin] = { ...d.v[twin], done: true }; }
    else if (free) { d.v[free] = mine; d.t[free] = Math.max(d.t[free] || 0, 1); }
    else note(f, d.v[f].text, mine.text);
  }
  if (gone && Object.values(batch.ops).some(op => op.first)) note('_del', '', '');
  return d;
}
const sameDoc = (a, b) => !!a && sameValue(a.v, b.v);

// Notes about entries that differed, in plain words
const FIELD = { km: 'run', litres: 'water (litres)', in: 'money in', out: 'money out', sleep: 'sleep', steps: 'steps', mins: 'length', target: 'target', client: 'Google client ID', id: 'Google Sheet', date: 'date', time: 'time', text: 'name', name: 'name', part: 'body part', parts: 'body parts', body: 'bodyweight', main: 'main muscles', also: 'secondary muscles', kg: 'weight', bmi: 'BMI', fat: 'body fat' };
function saveNotes(id, doc, notes) {
  if (!notes.length) return;
  const [kind, k] = splitId(id), v = doc.v, all = readKey(NOTES) || [];
  const where = kind === 'day' ? toDate(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : kind === 'money' || kind === 'balance' ? toDate(k + '-01').toLocaleDateString('en-GB', { month: 'long' }) : kind === 'sheet' ? 'Google Sheet' : kind === 'workout' || kind === 'body' ? (kind === 'body' ? 'Body reading on ' : 'Workout on ') + toDate(v.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '“' + (v.text || v.name) + '”';
  const say = x => x && typeof x === 'object' ? x.value ?? x.text ?? (x.kg ? x.kg + ' kg × ' : '') + x.reps : x;
  for (const n of notes) {
    const line = n.field === '_del' ? where + ': already deleted on another device, so it was left out.'
      : where + ', ' + (n.field.startsWith('top.') ? 'top 3' : n.field.startsWith('sets.') ? 'a set' : FIELD[n.field] || n.field) + ': kept ' + say(n.kept) + '. The other figure was ' + say(n.other) + '.';
    if (!all.includes(line)) all.push(line);
  }
  writeKey(NOTES, all.slice(-200));
}

// ---- 4. Saving on this device ----
let last = new Map(), lastText = null;       // what was saved last time, to spot changes
function startStore() { if (linked()) { lastText = localStorage.getItem(KEY); last = flatten(s); } }
function tick(link) { return link.clock = Math.max(Date.now(), (link.clock || 0) + 1); }
function queue(changes) {
  const link = readKey(LINK), box = readKey(OUTBOX) || {}, t = tick(link);
  for (const [id, c] of changes) {
    const next = (box[id] ||= {}).next ||= {};
    for (const [f, v] of Object.entries(c)) {
      const was = next[f];
      if (f !== 'litres') { next[f] = { v, t }; continue; }
      const inc = (+v || 0) - (+last.get(id)?.litres || 0);
      next[f] = !was ? { inc, t } : was.inc !== undefined ? { inc: was.inc + inc, t } : { ...was, v: (+was.v || 0) + inc };
    }
  }
  writeKey(OUTBOX, box); writeKey(LINK, link);
}
// Saves the planner. "arrived" holds records from the cloud, which are merged with anything still waiting to be sent
function store(arrived = []) {
  try {
    if (!linked()) { localStorage.setItem(KEY, JSON.stringify(s)); return true; }
    nameNew(s);
    const base = last, now = flatten(s), mine = diff(base, now), saved = localStorage.getItem(KEY);
    if (mine.size) { queue(mine); last = now; }   // queue first: if the app closes now, nothing is lost
    if (saved && saved !== lastText) {        // the planner is open in another tab too: take in its changes
      for (const [id, c] of diff(base, flatten({ ...blank(), ...JSON.parse(saved) }))) {
        const own = mine.get(id) || {};
        if (own._del || (c._del && mine.has(id))) continue;
        if (c._del) { put(id, null); continue; }
        const f = { ...fieldsNow(id) };
        for (const [k, v] of Object.entries(c)) if (!(k in own)) { if (v === null) delete f[k]; else f[k] = v; }
        put(id, f);
      }
    }
    if (arrived.length) {
      const box = readKey(OUTBOX) || {}, link = readKey(LINK);
      for (const { id, doc } of arrived) {
        let d = doc; const wait = box[id];
        if (wait?.sent) d = merge(d, wait.sent, link.device);
        if (wait?.next) d = merge(d, { ops: wait.next }, link.device);
        put(id, alive(d) ? view(d) : null);
        for (const t of Object.values(doc.t)) if (t > (link.clock || 0)) link.clock = t;
      }
      writeKey(LINK, link);
    }
    const text = JSON.stringify(s);
    localStorage.setItem(KEY, text);
    last = flatten(s); lastText = text;
    return true;
  } catch (e) { console.warn('Not saved', e); return false; }
}

// ---- 5. Talking to Firebase ----
let cloud = null, user = null, stopListening = null, sending = false, syncBusy = '', syncError = '', needRules = false, pass = '', retryTimer;
const seen = {};                              // newest version of each record handled since opening
const LIMIT = 25000;
const within = p => { let t; return Promise.race([p, new Promise((_, no) => t = setTimeout(() => no({ code: 'unavailable' }), LIMIT))]).finally(() => clearTimeout(t)); };
const records = () => cloud.F.collection(cloud.db, 'users', user.uid, 'items');
const clean = d => ({ v: d.v || {}, t: d.t || {}, b: d.b || {}, ver: d.ver || 0 });

const SYNC_WORDS = {
  'auth/operation-not-allowed': 'Google sign-in isn’t switched on in Firebase yet.',
  'auth/invalid-credential': 'Firebase didn’t accept that sign-in. Check the client ID is the one from this Firebase project.',
  'auth/admin-restricted-operation': 'Firebase is blocking new accounts. Use the Google account you signed in with first.',
  'auth/network-request-failed': 'Couldn’t reach Google. Check your connection.',
  'auth/user-disabled': 'This account is disabled in Firebase.',
  'permission-denied': 'Firebase is refusing access. Your security rules need to be added, or they’re for a different account.',
  'not-found': 'Firebase has no database yet. Create the Firestore database.',
  'failed-precondition': 'The Firestore database isn’t ready yet. Try again in a minute.',
  'resource-exhausted': 'Firebase’s free daily limit is used up. Your changes are safe here and will sync tomorrow.',
  unavailable: 'Couldn’t reach Firebase. Your changes are safe here and will sync later.'
};
function syncFailed(e) {
  const code = (e?.code || '').replace(/^firestore\//, '');
  needRules = code === 'permission-denied';
  syncError = /api-key-not-valid/.test(code) ? 'Firebase didn’t recognise the apiKey. Check the details you pasted.' : SYNC_WORDS[code] || 'Syncing stopped: ' + (code || e?.message || 'unknown error') + '.';
  if (code === 'unavailable' && !navigator.onLine) syncError = '';
  clearTimeout(retryTimer);
  if (!needRules) retryTimer = setTimeout(resume, code === 'resource-exhausted' ? 36e5 : 3e4);
}
async function connect() {
  const c = readKey(SETUP);
  if (!c?.config || cloud) return;
  const [A, U, F] = await Promise.all([import('./firebase/firebase-app.js'), import('./firebase/firebase-auth.js'), import('./firebase/firebase-firestore.js')]);
  const app = A.initializeApp(c.config);
  // Stays signed in on this device until you sign out
  const auth = U.initializeAuth(app, { persistence: [U.indexedDBLocalPersistence, U.browserLocalPersistence] });
  cloud = { U, F, auth, db: F.initializeFirestore(app, { localCache: F.memoryLocalCache() }) };
  await auth.authStateReady();
  if (pass) {
    const key = pass; pass = '';
    try { await U.signInWithCredential(auth, U.GoogleAuthProvider.credential(null, key)); } catch (e) { syncFailed(e); clearTimeout(retryTimer); }
  }
  U.onAuthStateChanged(auth, u => { user = u; if (!u && stopListening) { stopListening(); stopListening = null; } resume(); });
}
let connecting = null;
async function startSync() {
  drawSync();
  try { await (connecting ||= connect().finally(() => connecting = null)); } catch (e) { syncError = 'The sync files couldn’t load. Your changes are safe here.'; }
  drawSync();
}
// Carries on from wherever things got to: first sync, then listening, then sending
let resuming = false;
async function resume() {
  clearTimeout(retryTimer);
  if (!cloud || !user || resuming) return drawSync();
  const link = readKey(LINK);
  if (link && link.uid !== user.uid) {
    syncError = 'This device already syncs with ' + link.email + '. Sign in with that account.';
    cloud.U.signOut(cloud.auth); return drawSync();
  }
  resuming = true;
  try {
    if (!link) await firstSync();
    needRules = false; syncError = '';
    if (!stopListening) listen();
  } catch (e) { syncFailed(e); }
  resuming = false; syncBusy = ''; drawSync();
  if (linked() && !needRules) send();
}
// The first time this device syncs: compare everything, then merge both ways
async function firstSync() {
  syncBusy = 'Comparing with your other devices…'; drawSync();
  const docs = (await within(cloud.F.getDocsFromServer(records()))).docs.map(d => ({ id: d.id, doc: clean(d.data()), at: d.data().at?.toMillis() || 0 }));
  document.activeElement?.blur();             // save anything half-typed
  if (!localStorage.getItem(BEFORE)) localStorage.setItem(BEFORE, JSON.stringify(s));
  nameOld(s, knownCloud(docs));
  const cloudDocs = new Map(docs.map(d => [d.id, d.doc])), box = {}, device = randomId();
  for (const [id, f] of flatten(s)) {
    const ops = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { v, t: 0, first: true }])), notes = [], there = cloudDocs.get(id);
    const d = merge(there, { ops }, device, notes);
    saveNotes(id, d, notes);
    if (!sameDoc(there, d)) box[id] = { next: ops };
  }
  // In this order, so closing the app half-way can't lose or double anything
  writeKey(OUTBOX, box);
  localStorage.setItem(KEY, JSON.stringify(s));
  writeKey(LINK, { uid: user.uid, email: user.email, device, seq: 0, kinds: KINDS, clock: Date.now(), cursor: Math.max(0, ...docs.map(d => d.at)) });
  startStore();
  arrive(docs);
}
function arrive(docs) {
  const fresh = docs.filter(d => d.doc.ver > (seen[d.id] || 0));
  if (!fresh.length) return;
  for (const d of fresh) seen[d.id] = d.doc.ver;
  const before = lastText;
  if (store(fresh) && lastText !== before) renderSoon();
}
// Waits for a drag or a tap to finish, so the page doesn't change under your finger
let renderTimer, touching = false;
function renderSoon() {
  clearTimeout(renderTimer);
  if (drag || touching) { renderTimer = setTimeout(renderSoon, 200); return; }
  render();
  if ($('progressSheet').open && goal) drawEntries();
}
function listen() {
  const { F } = cloud, link = readKey(LINK);
  if (link.kinds !== KINDS) { link.kinds = KINDS; link.cursor = 0; writeKey(LINK, link); }     // an older version may have skipped workouts
  const from = F.Timestamp.fromMillis(Math.max(0, (link.cursor || 0) - 12e4));
  stopListening = F.onSnapshot(F.query(records(), F.where('at', '>', from), F.orderBy('at')), snap => {
    const docs = snap.docChanges().filter(c => c.type !== 'removed').map(c => ({ id: c.doc.id, doc: clean(c.doc.data()), at: c.doc.data().at?.toMillis() || 0 }));
    arrive(docs);
    const l = readKey(LINK), newest = Math.max(l.cursor || 0, ...docs.map(d => d.at));
    if (newest > (l.cursor || 0)) writeKey(LINK, { ...l, cursor: newest });
    if (!snap.metadata.fromCache && syncError && !needRules) { syncError = ''; send(); }
    drawSync();
  }, e => { stopListening = null; syncFailed(e); drawSync(); });
}
// Sends waiting changes for several records at once. The cloud's copies are read and merged in one step
// (a "transaction"), so nothing another device wrote in between gets overwritten
async function sendSome(ids) {
  const box = readKey(OUTBOX) || {}, link = readKey(LINK), { F, db } = cloud;
  for (const id of ids) if (!box[id].sent) { box[id].sent = { seq: link.seq = (link.seq || 0) + 1, ops: box[id].next }; delete box[id].next; }
  writeKey(LINK, link); writeKey(OUTBOX, box);
  let results;
  await within(F.runTransaction(db, async tx => {
    const places = ids.map(id => F.doc(records(), id)), snaps = await Promise.all(places.map(p => tx.get(p)));
    results = ids.map((id, i) => {
      const there = snaps[i].exists() ? clean(snaps[i].data()) : null, { sent } = box[id], notes = [], doc = merge(there, sent, link.device, notes);
      if (there && (there.b[link.device] || 0) >= sent.seq) return { id, doc, notes };      // it arrived last time
      doc.ver++;
      tx.set(places[i], { ...doc, at: F.serverTimestamp() });
      return { id, doc, notes };
    });
  }));
  const now = readKey(OUTBOX) || {};
  for (const { id, doc, notes } of results) {
    saveNotes(id, doc, notes);
    if (now[id]?.sent?.seq === box[id].sent.seq) { delete now[id].sent; if (!now[id].next) delete now[id]; }
  }
  writeKey(OUTBOX, now);
  arrive(results);
}
async function send() {
  if (!cloud || !user || sending || needRules || !linked() || !navigator.onLine) return drawSync();
  sending = true; drawSync();
  const work = async () => {
    let size = 40, clashes = 0;
    for (let ids; (ids = Object.keys(readKey(OUTBOX) || {}).slice(0, size)).length;) {
      try { await sendSome(ids); }
      catch (e) {                         // another device was writing the same records: try fewer at a time
        if (!/aborted|failed-precondition/.test(e?.code || '') || ++clashes > 12) throw e;
        size = Math.max(1, Math.floor(size / 2));
        await new Promise(r => setTimeout(r, 100 + Math.random() * 400));
      }
      drawSync();
    }
  };
  try {
    // With the planner open in two tabs, only one sends at a time
    if (navigator.locks) await navigator.locks.request('planner-sync', work); else await work();
    syncError = '';
    const l = readKey(LINK); writeKey(LINK, { ...l, done: Date.now() });
  } catch (e) { syncFailed(e); }
  sending = false; drawSync();
}
let sendTimer;
function sendSoon() { if (!linked()) return; drawSync(); clearTimeout(sendTimer); sendTimer = setTimeout(send, 400); }

// ---- 6. Signing in. Google's own page opens, then comes straight back here ----
function syncSignIn() {
  const c = readKey(SETUP);
  syncError = !isSecureContext ? 'Google sign-in can’t work at this test address. Use your https address, or localhost on your PC.' : !navigator.onLine ? 'You’re offline.' : '';
  if (syncError) return drawSync();
  const state = 'sync-' + randomId();
  localStorage.setItem('planner-signin-sync', state);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: c.client, redirect_uri: appAddress(), response_type: 'token', scope: 'openid email profile', state, prompt: 'select_account' }));
}
// Returns true if this visit is a return from that page
function backForSync(p) {
  if (!(p.get('state') || '').startsWith('sync-')) return false;
  history.replaceState(null, '', '#2027');
  let expected = null;
  try { expected = localStorage.getItem('planner-signin-sync'); localStorage.removeItem('planner-signin-sync'); } catch (e) {}
  if (!expected || p.get('state') !== expected) syncError = 'That sign-in didn’t start here, so it was ignored. Please try again.';
  else if (p.has('error')) syncError = p.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed (' + p.get('error') + ').';
  else pass = p.get('access_token') || '';
  return true;
}
const rulesFor = uid => `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Only this one Google account can read or write, and only its own planner.
    // Everything else is refused.
    match /users/{userId}/items/{item} {
      allow read, create, update: if request.auth != null
        && request.auth.uid == userId
        && userId == '${uid}';
    }
  }
}`;

// ---- 7. The Sync box on the 2027 tab ----
function syncLine() {
  const link = readKey(LINK), waiting = Object.keys(readKey(OUTBOX) || {}).length;
  if (!link) return '';
  if (!user) return cloud ? 'Saved here. Sign in to sync.' : 'Saved on this device';
  if (!navigator.onLine) return 'Offline. ' + (waiting ? 'Saved here, and will sync when you’re back online.' : 'Everything so far is synced.');
  if (syncError) return 'Saved here, not synced';
  return sending || waiting ? 'Syncing…' : 'Synced';
}
function drawSync() {
  const c = readKey(SETUP), link = readKey(LINK), waiting = Object.keys(readKey(OUTBOX) || {}).length, notes = readKey(NOTES) || [];
  $('syncState').textContent = link ? syncLine().split('.')[0] : '';
  $('syncNote').textContent = syncBusy || syncError || (!c ? 'Keep your phone, laptop and tablet the same. Only your Google account can see it.'
    : !link ? (user ? 'Signed in as ' + user.email + '.' : 'Set up. Now sign in with Google.')
    : !user ? (cloud ? 'Signed out. Changes are saved here, and will sync when you sign in.' : 'Starting…')
    : 'Signed in as ' + user.email + '. ' + (waiting ? plural(waiting, 'change') + ' waiting to sync.' : 'Everything is synced.'));
  $('rulesBox').hidden = !(needRules && user);
  if (user) $('rulesText').value = rulesFor(user.uid);
  $('syncIn').hidden = !c || !!user;
  $('syncIn').disabled = !!syncBusy;
  $('syncOut').hidden = !user;
  $('syncSetup').textContent = c ? 'Settings' : 'Set up';
  $('syncReport').hidden = !notes.length;
  $('syncReportHead').textContent = plural(notes.length, 'entry').replace('entrys', 'entries') + ' differed between devices';
  $('syncNotes').replaceChildren(...notes.map(n => el('li', '', n)));
  $('syncBefore').hidden = !localStorage.getItem(BEFORE);
  if (link) $('status').textContent = syncLine();
}
async function copyText(box, button, problem) {
  const was = button.textContent;
  try { await navigator.clipboard.writeText(box.value); button.textContent = 'Copied'; setTimeout(() => button.textContent = was, 2000); }
  catch (e) { box.focus(); box.select(); problem.textContent = 'Couldn’t copy. Press and hold the text to copy it.'; }
}
function syncButtons() {
  $('syncSetup').onclick = () => {
    const c = readKey(SETUP);
    $('fireConfig').value = c ? JSON.stringify({ ...c.config, client: c.client }, null, 1) : '';
    $('fireClient').value = c?.client || '';
    $('fireAddress').value = appAddress();
    $('fireProblem').textContent = '';
    $('fireCopy').hidden = !c;
    $('fireSheet').showModal();
  };
  $('fireAddressCopy').onclick = () => copyText($('fireAddress'), $('fireAddressCopy'), $('fireProblem'));
  $('fireCopy').onclick = () => copyText($('fireConfig'), $('fireCopy'), $('fireProblem'));
  $('fireCancel').onclick = () => $('fireSheet').close();
  $('fireConfig').oninput = () => { const m = $('fireConfig').value.match(/client["']?\s*:\s*["']([^"']+)/); if (m) $('fireClient').value = m[1]; };
  $('fireForm').onsubmit = e => {
    e.preventDefault();
    const config = {};
    for (const [, k, v] of $('fireConfig').value.matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']+)["']/g)) if (['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].includes(k)) config[k] = v;
    const client = $('fireClient').value.trim(), was = readKey(SETUP);
    const problem = !config.apiKey || !config.projectId ? 'Paste the whole firebaseConfig box from Firebase. It includes apiKey and projectId.'
      : /^GOCSPX/i.test(client) ? 'That’s the client secret. Don’t use it anywhere. The client ID ends in .apps.googleusercontent.com.'
      : !/^[\w-]+\.apps\.googleusercontent\.com$/.test(client) ? 'The Web client ID should end in .apps.googleusercontent.com.'
      : linked() && was && was.config.projectId !== config.projectId ? 'This device already syncs with the project ' + was.config.projectId + '.' : '';
    $('fireProblem').textContent = problem;
    if (problem) return;
    writeKey(SETUP, { config, client });
    $('fireSheet').close();
    if (cloud) return location.reload();      // start again with the new details
    syncError = ''; startSync();
  };
  $('syncIn').onclick = syncSignIn;
  $('syncOut').onclick = () => { if (confirm('Sign out on this device?\n\nYour planner stays here, but stops syncing until you sign in again.')) { syncError = ''; needRules = false; cloud.U.signOut(cloud.auth); } };
  $('rulesCopy').onclick = () => copyText($('rulesText'), $('rulesCopy'), $('syncNote'));
  $('rulesTry').onclick = () => { needRules = false; syncError = ''; resume(); };
  $('syncBefore').onclick = () => saveFile(JSON.parse(localStorage.getItem(BEFORE)), 'planner-before-sync.json').catch(e => { if (e.name !== 'AbortError') toast('Couldn’t save the file.'); });
  addEventListener('online', () => { syncError = ''; cloud ? resume() : startSync(); });
  addEventListener('offline', drawSync);
  addEventListener('pointerdown', () => touching = true, true);
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => setTimeout(() => touching = false, 50), true);
  addEventListener('storage', e => {          // the planner is open in another tab
    if (e.key === LINK && !e.oldValue) location.reload();
    else if (e.key === KEY && linked()) { if (store()) renderSoon(); }
  });
}
