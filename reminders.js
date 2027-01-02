// ---------- REMINDERS: ALERTS ON YOUR PHONE. v3.08 ----------
// Your Cloudflare Worker does the checking and sends the alerts, because an iPhone web app can't run while it's closed.
// This file shows your reminders, and tells the Worker today's progress for the items you have reminders on, and nothing else.
const REMIND = 'planner2027-reminders';   // a copy of your reminders, and what the Worker has been told: this device only. The Worker holds the real list
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
let remindBusy = false, remindError = '', remindLine = Promise.resolve(), remindTimer, remindLooked = 0, remindE = null, remindPick = [];
function reminding() {                 // null until it's set up, or if the relay has changed
  try { const x = JSON.parse(localStorage.getItem(REMIND)); return x && x.url === relay()?.url ? x : null; } catch (e) { return null; }
}
const keepReminding = x => localStorage.setItem(REMIND, JSON.stringify(x));
const REMIND_WORDS = {
  method: 'Your relay needs the new code first. Paste in the latest worker.js and deploy it.',
  no_database: 'The relay has the new code. Next, add the database: a D1 database bound as PLANNER_DB.',
  database: 'The relay’s database returned an error. Try again in a minute.',
  reminder: 'The relay didn’t understand that reminder.',
  too_many: 'That’s the most reminders it can hold. Delete one first.'
};
async function askRelay(body, leaving) {
  const r = relay();
  if (!r) throw new Error('Set up the Garmin box first. Reminders use the same private relay.');
  if (!navigator.onLine) throw new Error('You’re offline.');
  let res, x; const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
  try { res = await fetch(r.url + '/reminders', { method: 'POST', headers: { Authorization: 'Bearer ' + r.pass }, body: JSON.stringify(body), cache: 'no-store', credentials: 'omit', signal: stop.signal, keepalive: !!leaving }); x = await res.json(); }
  catch (e) { throw new Error('Couldn’t reach the relay. Try again in a moment.'); }
  finally { clearTimeout(timer); }
  if (!res.ok) throw new Error(REMIND_WORDS[x?.error] || GARMIN_WORDS[x?.error] || 'The relay returned an error (' + res.status + ').');
  if (!Array.isArray(x?.reminders)) throw new Error('That address isn’t your relay.');
  return x;
}

// What the Worker hasn't been told yet. Only items with a reminder that's switched on are ever sent
function remindNews(st, list = st.list) {
  const today = key(new Date()), v = dayView(today), on = list.filter(r => r.on), want = {}, news = {};
  const told = { ...st.told?.fixed, ...(st.told?.day === today ? st.told.items : {}) }, has = i => on.some(r => r.item === i);
  if (on.length) want.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London';
  if (has('water')) want.litres = litres(v);
  if (has('steps')) want.steps = +v.steps || 0;
  for (const h of s.habits) if (has('habits') || has('h:' + h.id)) { want['n:' + h.id] = h.name.slice(0, 200); want['h:' + h.id] = v.habits?.[h.id] ? 1 : 0; }
  for (const k of Object.keys(told)) if (k.startsWith('n:') && !s.habits.some(h => 'n:' + h.id === k)) want[k] = '';      // a habit you've deleted
  // Nothing logged yet isn't news. That way a laptop that's behind can't wipe what your phone has sent
  for (const [k, x] of Object.entries(want)) if (told[k] === undefined ? x !== 0 && x !== '' : told[k] !== x) news[k] = x;
  return news;
}
const lasting = k => k === 'tz' || k.startsWith('n:');
const pickItems = (o, keep) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => keep(k)));
// One request at a time, so an older figure can't arrive after a newer one
function remind(body = {}, leaving = false) {
  const go = async () => {
    const r = relay(), st = reminding() || { url: r?.url, list: [] }, day = key(new Date());
    const list = body.save ? [...st.list.filter(x => x.id !== body.save.id), body.save] : st.list, items = remindNews(st, list);
    const x = await askRelay({ me: st.device, ...body, ...(Object.keys(items).length ? { progress: { day, items } } : {}) }, leaving);
    const now = reminding() || st, same = !now.epoch || now.epoch === x.epoch;      // a new database knows nothing yet
    keepReminding({ ...now, url: r.url, list: x.reminders, key: x.key, epoch: x.epoch, known: x.known, at: Date.now(), ran: x.ran ? Date.now() - (x.now - x.ran) : 0,
      told: { day, items: { ...(same && now.told?.day === day ? now.told.items : {}), ...pickItems(items, k => !lasting(k)) }, fixed: { ...(same ? now.told?.fixed : {}), ...pickItems(items, lasting) } } });
    return x;
  };
  const run = remindLine.then(go); remindLine = run.catch(() => {});
  return run;
}
// Called whenever the page is drawn: if something with a reminder has changed, tell the Worker a moment later
function autoRemind() {
  const st = reminding();
  if (!st || !navigator.onLine || !Object.keys(remindNews(st)).length) return;
  clearTimeout(remindTimer); remindTimer = setTimeout(() => remind().then(drawReminders).catch(() => {}), 600);
}
// When you leave the app, send it straight away
function leaveRemind() { const st = reminding(); if (st && navigator.onLine && Object.keys(remindNews(st)).length) { clearTimeout(remindTimer); remind({}, true).catch(() => {}); } }

// ---- Alerts on this device ----
const canAlert = () => 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator && isSecureContext;
const helper = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('The planner isn’t ready yet. Close it, open it again, then retry.')), 10000))]);
const keyBytes = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function subscribe(k) {
  const push = (await helper()).pushManager, want = keyBytes(k); let sub = await push.getSubscription();
  const had = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
  if (sub && had && had.join() !== want.join()) { await sub.unsubscribe(); sub = null; }
  sub ||= await push.subscribe({ userVisibleOnly: true, applicationServerKey: want });
  const { endpoint, keys } = sub.toJSON();
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}
async function alertsOn() {
  if (!canAlert()) { remindError = /iPhone|iPad/.test(navigator.userAgent) ? 'Open the planner from its Home Screen icon, on iOS 16.4 or newer, to turn on alerts.' : 'This browser can’t show alerts here.'; return drawReminders(); }
  const asked = Notification.requestPermission();      // has to come first, straight from your tap
  await doRemind(async () => {
    if (await asked !== 'granted') throw new Error('Alerts aren’t allowed. Turn them on in iPhone Settings > Notifications > Planner, then try again.');
    const device = await subscribe((reminding()?.key) || (await remind()).key);
    await remind({ device, me: device.endpoint });
    keepReminding({ ...reminding(), device: device.endpoint, known: true });
    toast('Alerts are on for this device');
  });
}
async function alertsOff() {
  await doRemind(async () => {
    const st = reminding(), sub = canAlert() && await (await helper()).pushManager.getSubscription();
    await remind({ forget: st.device });
    if (sub) await sub.unsubscribe();
    keepReminding({ ...reminding(), device: undefined, known: false });
    toast('Alerts are off for this device');
  });
}
// Phones sometimes drop the permission quietly, so this looks each time you open the planner, and repairs it if it can
async function lookReminders() {
  const st = reminding();
  if (!st || !navigator.onLine || document.hidden || Date.now() - remindLooked < 6e4) return;
  remindLooked = Date.now();
  try {
    const x = await remind();
    if (st.device && canAlert() && Notification.permission === 'granted') {
      const device = await subscribe(x.key);
      if (!x.known || device.endpoint !== st.device) { await remind({ device, me: device.endpoint, ...(device.endpoint !== st.device ? { forget: st.device } : {}) }); keepReminding({ ...reminding(), device: device.endpoint, known: true }); }
    }
    remindError = '';
  } catch (e) { remindError = e.message; }
  drawReminders();
}
async function doRemind(job) {         // shows that it's working, and explains what went wrong
  if (remindBusy) return false;
  remindBusy = true; remindError = ''; drawReminders(); let fine = true;
  try { await job(); } catch (e) { remindError = e.message; fine = false; }
  remindBusy = false; drawReminders();
  return fine;
}

// ---- The Reminders box on the 2027 page ----
const remindName = r => r.item === 'steps' ? 'Steps below ' + numText(STEP_GOAL) : r.item === 'water' ? 'Water below ' + WATER_GOAL + ' litres' : r.item === 'habits' ? 'Any habit not ticked' : s.habits.find(h => 'h:' + h.id === r.item)?.name || 'A habit you’ve deleted';
const remindDays = d => d.length === 7 ? 'every day' : d.length === 5 && !d.includes(0) && !d.includes(6) ? 'weekdays' : d.length === 2 && d.includes(0) && d.includes(6) ? 'weekends' : DAYS.filter(([n]) => d.includes(n)).map(([, w]) => w).join(', ');
function drawReminders() {
  const st = reminding(), list = [...(st?.list || [])].sort((a, b) => a.time < b.time ? -1 : a.time > b.time ? 1 : a.id < b.id ? -1 : 1), on = list.some(r => r.on);
  const blocked = st?.device && canAlert() && Notification.permission !== 'granted';
  $('remindState').textContent = !st ? '' : st.device && !blocked ? 'Alerts on' : 'Alerts off here';
  $('remindAdd').hidden = !st; $('remindAdd').disabled = remindBusy;
  $('remindNote').textContent = remindBusy ? 'Working…' : remindError ? remindError
    : !st ? 'Get an alert if your steps, water or habits aren’t done by a time you choose.'
    : st.at - st.ran > 6e5 ? 'Cloudflare’s schedule isn’t running, so nothing will be sent. Add the Cron Trigger. It can take 15 minutes to start.'
    : blocked ? 'Alerts have been turned off in this phone’s settings. Allow them under Notifications, then tap Turn on alerts.'
    : !list.length ? 'Tap + Add to make your first reminder.' : !st.device ? 'Alerts aren’t on for this device.' : on ? 'You’ll only get an alert if that item isn’t done.' : 'All your reminders are switched off.';
  $('remindList').replaceChildren(...list.map(r => {
    const li = el('li', r.on ? '' : 'off'), open = btn('item', remindName(r), 'Edit reminder: ' + remindName(r) + ', ' + r.time, () => openReminder(r)), flip = btn('switch', '', remindName(r) + ' at ' + r.time, () => saveReminder({ ...r, on: !r.on }));
    open.append(el('small', '', r.time + ', ' + remindDays(r.days) + (r.on ? '' : ' (off)')));
    flip.setAttribute('role', 'switch'); flip.setAttribute('aria-checked', r.on); flip.disabled = remindBusy;
    li.append(open, flip);
    return li;
  }));
  $('remindOn').hidden = !!st?.device && !blocked; $('remindOn').textContent = st ? 'Turn on alerts' : 'Set up';
  $('remindTest').hidden = $('remindOff').hidden = !st?.device || blocked;
  for (const id of ['remindOn', 'remindTest', 'remindOff']) $(id).disabled = remindBusy;
}
const saveReminder = r => doRemind(() => remind({ save: { id: r.id, item: r.item, time: r.time, days: r.days, on: r.on, ...(r.item === 'steps' ? { goal: STEP_GOAL } : r.item === 'water' ? { goal: WATER_GOAL } : {}) } }));

// ---- Adding, editing and deleting ----
function drawRemindDays() {
  $('remindDays').replaceChildren(...DAYS.map(([n, w]) => { const b = btn('', w, '', () => { remindPick = remindPick.includes(n) ? remindPick.filter(x => x !== n) : [...remindPick, n]; drawRemindDays(); }); b.setAttribute('aria-pressed', remindPick.includes(n)); return b; }));
}
function openReminder(r) {
  remindE = r || null; remindPick = r ? [...r.days] : DAYS.map(([n]) => n);
  const choices = [['steps', 'Steps below ' + numText(STEP_GOAL)], ['water', 'Water below ' + WATER_GOAL + ' litres'], ['habits', 'Any habit not ticked'], ...s.habits.map(h => ['h:' + h.id, 'Habit: ' + h.name])];
  if (r && !choices.some(([v]) => v === r.item)) choices.push([r.item, remindName(r)]);
  $('remindItem').replaceChildren(...choices.map(([v, t]) => new Option(t, v)));
  $('remindItem').value = r?.item || 'steps'; $('remindTime').value = r?.time || '20:00';
  $('remindHead').textContent = r ? 'Edit reminder' : 'New reminder'; $('remindDelete').hidden = !r; $('remindProblem').textContent = '';
  drawRemindDays(); $('remindSheet').showModal();
}
async function sendReminder(job) {     // keeps the pop-up open if it didn't work, so nothing you typed is lost
  for (const b of $('remindSheet').querySelectorAll('.row button')) b.disabled = true;
  $('remindProblem').textContent = 'Saving…';
  const fine = await job();
  for (const b of $('remindSheet').querySelectorAll('.row button')) b.disabled = false;
  if (fine) $('remindSheet').close(); else $('remindProblem').textContent = remindError || 'Still busy. Try again in a moment.';
}
function reminderButtons() {
  $('remindOn').onclick = () => reminding() ? alertsOn() : relay() ? doRemind(remind) : $('garminSetup').click();
  $('remindAdd').onclick = () => openReminder();
  $('remindOff').onclick = alertsOff;
  $('remindTest').onclick = () => doRemind(async () => {
    const x = await remind({ test: reminding().device });
    if (x.test !== 'sent') { if (x.test === 'gone') keepReminding({ ...reminding(), device: undefined, known: false }); throw new Error(x.test === 'gone' ? 'This phone’s alert address has expired. Tap Turn on alerts again.' : 'Apple didn’t accept the alert. Try again in a few minutes.'); }
    toast('Test sent. It should arrive in a few seconds');
  });
  $('remindForm').onsubmit = e => {
    e.preventDefault();
    const time = $('remindTime').value, problem = !/^\d\d:\d\d/.test(time) ? 'Choose a time.' : !remindPick.length ? 'Choose at least one day.' : '';
    $('remindProblem').textContent = problem; if (problem) return;
    sendReminder(() => saveReminder({ id: remindE?.id || randomId(), item: $('remindItem').value, time: time.slice(0, 5), days: [...remindPick].sort(), on: remindE ? remindE.on : true }));
  };
  $('remindDelete').onclick = () => { const id = remindE.id; sendReminder(() => doRemind(() => remind({ remove: id }))); };
  $('remindCancel').onclick = () => $('remindSheet').close();
  document.addEventListener('visibilitychange', () => { if (document.hidden) leaveRemind(); else lookReminders(); });
}
