// ---------- MUSCLES: A 3D FIGURE THAT SHOWS WHAT YOU'VE TRAINED. v2.22 ----------
// The order matters: it matches the muscle numbers inside figure.bin. "turn" is the side a muscle is best seen from
const FRONT = 0, BACK = Math.PI;
const MUSCLES = [
  ['chest', 'Chest', FRONT], ['front', 'Front shoulders', FRONT], ['side', 'Side shoulders', .9], ['rear', 'Rear shoulders', BACK], ['traps', 'Traps', BACK], ['upper', 'Upper back', BACK],
  ['lats', 'Lats', BACK], ['lower', 'Lower back', BACK], ['biceps', 'Biceps', FRONT], ['triceps', 'Triceps', BACK], ['forearms', 'Forearms', FRONT], ['abs', 'Abs', FRONT],
  ['obliques', 'Obliques', .6], ['glutes', 'Glutes', BACK], ['quads', 'Quads', FRONT], ['hams', 'Hamstrings', BACK], ['inner', 'Inner thighs', FRONT], ['calves', 'Calves', BACK]
].map(([id, name, turn]) => ({ id, name, turn }));
const muscleName = id => MUSCLES.find(m => m.id === id)?.name || id;
const isMuscle = id => MUSCLES.some(m => m.id === id);
// Main muscles, then secondary ones. Yours can be changed in the exercise's Edit box
const USES = {
  'Bench press': 'chest|front triceps', 'Incline dumbbell press': 'chest|front triceps', 'Chest fly': 'chest|front', 'Chest press machine': 'chest|front triceps', 'Press-up': 'chest|front triceps abs', 'Dip': 'chest triceps|front',
  'Deadlift': 'lower glutes hams|quads traps upper forearms', 'Lat pulldown': 'lats|biceps upper', 'Seated cable row': 'upper lats|biceps rear', 'Barbell row': 'upper lats|biceps rear lower', 'Dumbbell row': 'lats upper|biceps rear',
  'Pull-up': 'lats|biceps upper forearms', 'Chin-up': 'lats biceps|upper forearms',
  'Overhead press': 'front|side triceps traps', 'Dumbbell shoulder press': 'front|side triceps', 'Lateral raise': 'side|traps', 'Face pull': 'rear|upper traps', 'Rear delt fly': 'rear|upper',
  'Dumbbell curl': 'biceps|forearms', 'Hammer curl': 'biceps|forearms', 'Barbell curl': 'biceps|forearms', 'Triceps pushdown': 'triceps|', 'Skull crusher': 'triceps|',
  'Squat': 'quads glutes|hams lower inner', 'Leg press': 'quads|glutes hams', 'Romanian deadlift': 'hams glutes|lower forearms', 'Leg curl': 'hams|calves', 'Leg extension': 'quads|', 'Calf raise': 'calves|', 'Lunge': 'quads glutes|hams inner', 'Bodyweight squat': 'quads glutes|hams',
  'Cable crunch': 'abs|obliques', 'Sit-up': 'abs|obliques', 'Hanging leg raise': 'abs|obliques forearms', 'Russian twist': 'obliques|abs'
};
const words = t => t.split(' ').filter(Boolean);
const STANDARD = new Map();                   // by name and by id, so a renamed suggestion keeps its muscles
for (const [name, uses] of Object.entries(USES)) { const [main, also] = uses.split('|').map(words); STANDARD.set(low(name), { main, also }); STANDARD.set(hash(entryKey('exercise', { name }) + 0), { main, also }); }
function musclesOf(x) {
  if (x.main || x.also) return { main: (x.main || []).filter(isMuscle), also: (x.also || []).filter(isMuscle) };
  return STANDARD.get(low(x.name)) || STANDARD.get(x.id) || { main: [], also: [] };
}

// ---- Working it out ----
const RANGES = { today: ['Today', 8, 'today'], week: ['This week', 16, 'this week'], month: ['This month', 50, 'this month'] };     // the second number is how many sets is "full" brightness
let fitView = 'activity', range = 'week', muscleE = null;
function inRange(k, r = range) {
  const now = new Date();
  return r === 'today' ? k === key(now) : r === 'week' ? k >= key(weekDates()[0]) && k <= key(weekDates()[6]) : k.startsWith(month());
}
// Sets for each muscle. A main muscle counts a whole set, a secondary one counts half
function muscleSets(r = range) {
  const out = Object.fromEntries(MUSCLES.map(m => [m.id, 0]));
  for (const w of s.workouts) if (inRange(w.date, r)) for (const t of w.sets) {
    const { main, also } = musclesOf(exercise(t.x));
    for (const m of main) out[m]++;
    for (const m of also) if (!main.includes(m)) out[m] += .5;
  }
  return out;
}
// Strength change: the best of the last 4 weeks against the best of the 4 weeks before. null = not enough data
function strengthChange(x) {
  const now = new Date(), a = key(addDays(now, -27)), b = key(addDays(now, -55)), today = key(now);
  let recent = 0, before = 0;
  for (const r of sessions(x)) {
    const v = x.body ? r.reps : r.max;
    if (r.date >= a && r.date <= today) recent = Math.max(recent, v); else if (r.date >= b && r.date < a) before = Math.max(before, v);
  }
  return recent > 0 && before > 0 ? (recent - before) / before * 100 : null;
}
// A muscle: the average of the exercises where it's a main muscle
function muscleChange(id) {
  const all = s.exercises.filter(x => musclesOf(x).main.includes(id)).map(strengthChange).filter(v => v !== null);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : null;
}
function changeWords(v) {
  if (v === null) return ['none', 'Not enough data yet'];
  const n = Math.round(Math.abs(v) * 10) / 10, t = (n >= 10 ? Math.round(n) : n) + '%';
  return n === 0 ? ['same', '→ 0%, no change'] : v > 0 ? ['up', '▲ ' + t + ' stronger'] : ['down', '▼ ' + t + ' weaker'];
}
const setCount = n => numText(n) + (n === 1 ? ' set' : ' sets');

// ---- The tab ----
function drawMuscles() {
  const on = fitView === 'muscles';
  for (const b of $('fitTabs').children) b.setAttribute('aria-pressed', b.dataset.view === fitView);
  for (const e of $('view-fitness').querySelectorAll(':scope > .side')) e.hidden = on;
  $('workoutTile').hidden = on; $('muscleTile').hidden = !on;
  if (!on) return;
  const sets = muscleSets(), full = RANGES[range][1];
  for (const b of $('ranges').children) b.setAttribute('aria-pressed', b.dataset.range === range);
  const worked = MUSCLES.filter(m => sets[m.id]).sort((a, b) => sets[b.id] - sets[a.id]), rest = MUSCLES.filter(m => !sets[m.id]);
  const chip = m => { const b = btn('', m.name, '', () => pickMuscle(m.id, true)); if (sets[m.id]) b.append(el('b', '', numText(sets[m.id]))); b.setAttribute('aria-pressed', m.id === muscleE); return b; };
  $('workedHead').textContent = worked.length ? 'Sets ' + RANGES[range][2] : 'Nothing logged ' + RANGES[range][2];
  $('worked').replaceChildren(...worked.map(chip));
  $('restHead').textContent = worked.length ? 'Not worked ' + RANGES[range][2] + ' (' + rest.length + ')' : 'All muscles';
  $('restBox').hidden = !rest.length; $('rest').replaceChildren(...rest.map(chip));
  $('scaleTop').textContent = full + '+ sets';
  const unset = s.exercises.filter(x => { const m = musclesOf(x); return !m.main.length && !m.also.length; });
  $('unset').hidden = !unset.length;
  $('unset').replaceChildren(...(unset.length ? [el('p', '', plural(unset.length, 'exercise') + (unset.length === 1 ? ' has' : ' have') + ' no muscles set, so ' + (unset.length === 1 ? 'it isn’t' : 'they aren’t') + ' counted:'), ...unset.map(x => btn('', 'Set ' + x.name, '', () => openExercise(x)))] : []));
  drawMuscle(sets);
  figure.show(MUSCLES.map(m => Math.min(1, sets[m.id] / full)), MUSCLES.findIndex(m => m.id === muscleE));
}
// The small summary on Today: this week, from the front and the back
function drawMini() {
  if (tab !== 'today') return;
  const sets = muscleSets('week'), week = s.workouts.filter(w => w.sets.length && inRange(w.date, 'week')), top = MUSCLES.filter(m => sets[m.id]).sort((a, b) => sets[b.id] - sets[a.id]);
  const changes = s.exercises.map(strengthChange).filter(v => v !== null), [kind, text] = changeWords(changes.length ? changes.reduce((a, b) => a + b, 0) / changes.length : null);
  const row = (name, value, c) => { const d = el('div'); d.append(el('dt', '', name), el('dd', c, value)); return d; };
  $('miniStats').replaceChildren(
    row('Trained', week.length ? plural(week.length, 'workout') + ', ' + setCount(week.reduce((n, w) => n + w.sets.length, 0)) : 'Nothing logged yet'),
    row('Most worked', top.length ? top.slice(0, 3).map(m => m.name + ' ' + numText(sets[m.id])).join(', ') : '–'),
    row('Muscles worked', top.length + ' of ' + MUSCLES.length),
    row('Strength, last 4 weeks', text, kind));
  $('miniFigure').hidden = !figure.snapshot($('miniCanvas'), MUSCLES.map(m => Math.min(1, sets[m.id] / RANGES.week[1])));
}
function openMuscles() { fitView = 'muscles'; range = 'week'; showTab('fitness'); }

function pickMuscle(id, turn) {
  muscleE = id;
  if (turn && id) figure.turn(MUSCLES.find(m => m.id === id).turn);
  drawMuscles();
  // On a phone, move just enough to show the headline figures, so the 3D figure stays in view
  const hidden = $('musclePanel').getBoundingClientRect().top + 150 - (innerHeight - $('tabs').offsetHeight - 24);
  if (id && innerWidth < 900 && hidden > 0) scrollBy({ top: hidden, behavior: calm.matches ? 'auto' : 'smooth' });
}
function drawMuscle(sets) {
  const id = muscleE;
  $('muscleHint').hidden = !!id; $('muscleInfo').hidden = !id;
  if (!id) return;
  const rows = s.exercises.map(x => { const m = musclesOf(x), role = m.main.includes(id) ? 'main' : m.also.includes(id) ? 'secondary' : ''; return role && { x, role, days: sessions(x) }; }).filter(r => r && r.days.length)
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'main' ? -1 : 1) || (a.days.at(-1).date < b.days.at(-1).date ? 1 : -1));
  const lastDay = rows.map(r => r.days.at(-1).date).sort().at(-1), [kind, text] = changeWords(muscleChange(id));
  $('muscleName').textContent = muscleName(id);
  $('muscleSets').textContent = setCount(sets[id]) + ' ' + RANGES[range][2];
  $('muscleLast').textContent = lastDay ? shortDay(lastDay, lastDay.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }) : 'Never logged';
  $('muscleStrength').className = kind; $('muscleStrength').textContent = text;
  $('muscleList').replaceChildren(...rows.map(({ x, role, days }) => {
    const n = s.workouts.reduce((a, w) => a + (inRange(w.date) ? setsOf(w, x.id).length : 0), 0), [k, t] = changeWords(strengthChange(x)), li = el('li'), b = btn('item', x.name, '', () => { fitView = 'activity'; partM = partOf(x); progE = x; progAt = null; render(); $('progTile').scrollIntoView(); });
    b.append(el('small', '', (role === 'main' ? 'Main' : 'Secondary, counts half') + ' · ' + setCount(n) + ' · last ' + shortDay(days.at(-1).date)), el('small', 'change ' + k, t));
    li.append(b, el('span', 'chev', '›'));
    return li;
  }));
  const ideas = exerciseIdeas(id, rows);
  $('muscleIdeas').textContent = rows.length ? '' : ideas ? 'Exercises for this: ' + ideas + '.' : 'No exercises for this yet.';
  $('muscleIdeas').hidden = !!rows.length;
}
const exerciseIdeas = id => Object.entries(USES).filter(([, u]) => words(u.split('|')[0]).includes(id)).map(([n]) => n).slice(0, 4).join(', ');

// Choosing muscles in the exercise's Edit box: tap once for main, twice for secondary, three times for off
let chosenM = {};
function drawChosen() {
  $('exMuscles').replaceChildren(...MUSCLES.map(m => {
    const v = chosenM[m.id], b = btn(v || '', m.name + (v === 'main' ? ' · main' : v ? ' · secondary' : ''), m.name + ', ' + (v || 'not used'), () => { chosenM[m.id] = v === 'main' ? 'also' : v ? undefined : 'main'; drawChosen(); $('exMuscles').children[MUSCLES.indexOf(m)].focus(); });
    b.setAttribute('aria-label', m.name + ', ' + (v === 'main' ? 'main' : v ? 'secondary' : 'not used'));
    return b;
  }));
}
function startChosen(x) { const m = x ? musclesOf(x) : { main: [], also: [] }; chosenM = {}; for (const k of m.also) chosenM[k] = 'also'; for (const k of m.main) chosenM[k] = 'main'; drawChosen(); }
const readChosen = () => ({ main: MUSCLES.filter(m => chosenM[m.id] === 'main').map(m => m.id), also: MUSCLES.filter(m => chosenM[m.id] === 'also').map(m => m.id) });

// ---- The 3D figure ----
// Drawn with WebGL, which is built into the browser. Each point of the figure knows its muscle's number (1 to 18)
const figure = (() => {
  let gl, prog, edge, shape = null, count = 0, data = null, state = '', levels = MUSCLES.map(() => 0), chosen = -1, angle = 0, tilt = 0, frame = 0, goal = null, spin = 0, box, last = 0, failed = 0;
  // Drawn like a diagram: flat colours, dark gaps between muscles and a white outline. The head and hands are left empty.
  // Numbers above 18: 19 other muscles and feet, 20 hands, 21 head, 22 hair. n.w says how far a point is from its muscle's edge
  const VERT = `attribute vec4 a; attribute vec4 n; uniform mat3 r; uniform vec2 s; uniform float lv[23]; uniform float pick; varying vec3 v; varying vec4 c;
    void main(){ vec3 p = r * (a.xyz / 30000.0); gl_Position = vec4(p.x*s.x, p.y*s.y, -p.z*.5, 1.0); v = r * n.xyz; int g = int(a.w + .5); c = vec4(lv[g], n.w / 127.0, a.w, pick); }`;
  const FRAG = `precision highp float; varying vec3 v; varying vec4 c; uniform vec3 rest, low, glow, gap, line, empty; uniform float sel;
    void main(){ float g = floor(c.z + .5);
      if (c.w > .5) { gl_FragColor = vec4(g / 255.0, 0.0, 0.0, 1.0); return; }
      vec3 n = normalize(v); float k = c.x, light = .84 + .2 * max(dot(n, normalize(vec3(-.35,.5,.8))), 0.0);
      vec3 col = g > 19.5 ? empty : k > 0.0 ? mix(low, glow, k) : rest;
      if (abs(g - sel) < .5) { float s = step(.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 9.0)); col = mix(col, vec3(1.0), .3 + .4 * s); }
      col *= light;
      if (g > 19.5) col = mix(col, line, g < 20.5 ? smoothstep(.45, .12, n.z) * .5 : 0.0);      // a faint line, so fingers still show
      else col = mix(gap, col, smoothstep(.16, .34, c.y));
      gl_FragColor = vec4(col, 1.0); }`;
  // The outline: looks at a silhouette of the figure, and paints white wherever the edge is close by
  const EDGE_V = `attribute vec2 q; varying vec2 u; void main(){ u = q * .5 + .5; gl_Position = vec4(q, 0.0, 1.0); }`;
  const EDGE_F = `precision mediump float; varying vec2 u; uniform sampler2D shape; uniform vec2 px; uniform vec3 line;
    float at(float x, float y){ return step(.001, texture2D(shape, u + vec2(x, y) * px).a); }
    void main(){ float a = at(0.,0.); a += at(1.,0.) + at(-1.,0.) + at(0.,1.) + at(0.,-1.) + at(.71,.71) + at(-.71,.71) + at(.71,-.71) + at(-.71,-.71);
      a += at(.5,0.) + at(-.5,0.) + at(0.,.5) + at(0.,-.5); gl_FragColor = vec4(line, min(1.0, a * .4)); }`;
  const shader = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const say = text => { $('figureNote').textContent = text; $('figureNote').hidden = !text; };
  function build() {
    gl = box.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
    if (!gl) throw new Error('no webgl');
    prog = gl.createProgram(); gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG)); gl.bindAttribLocation(prog, 0, 'a'); gl.bindAttribLocation(prog, 1, 'n'); gl.linkProgram(prog); gl.useProgram(prog);
    const head = new Uint32Array(data, 0, 4), points = head[2]; count = head[3];
    const load = (kind, part) => { gl.bindBuffer(kind, gl.createBuffer()); gl.bufferData(kind, part, gl.STATIC_DRAW); };
    load(gl.ARRAY_BUFFER, new Int16Array(data, 16, points * 4)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.SHORT, false, 0, 0);
    load(gl.ARRAY_BUFFER, new Int8Array(data, 16 + points * 8, points * 4)); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, false, 0, 0);
    load(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(data, 16 + points * 12, count));
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    edge = gl.createProgram(); gl.attachShader(edge, shader(gl.VERTEX_SHADER, EDGE_V)); gl.attachShader(edge, shader(gl.FRAGMENT_SHADER, EDGE_F)); gl.bindAttribLocation(edge, 2, 'q'); gl.linkProgram(edge);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    shape = null;
  }
  async function start() {
    if (state || Date.now() - failed < 5000) return;
    state = 'loading'; say('Loading the figure…');
    box = $('figure');
    try {
      if (!data) { const r = await fetch('figure.bin'); if (!r.ok) throw new Error('missing'); const d = await r.arrayBuffer(); if (new Uint32Array(d, 0, 1)[0] !== 0x59444f42) throw new Error('not a figure'); data = d; }
      build(); state = 'ready'; say(''); draw(); drawMini();
    } catch (e) { state = ''; failed = Date.now(); say(e.message === 'no webgl' ? 'This device can’t show the 3D figure. You can still tap a muscle’s name.' : 'The figure couldn’t load. You can still tap a muscle’s name.'); if (e.message === 'no webgl') state = 'none'; drawMini(); }
  }
  const colour = (h, sat, l) => { sat /= 100; l /= 100; const f = n => { const k = (n + h / 30) % 12; return l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
  // A hidden picture to draw into
  function offscreen(w, h, depth) {
    const f = gl.createFramebuffer(), t = gl.createTexture(), z = depth && gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (z) { gl.bindRenderbuffer(gl.RENDERBUFFER, z); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z); }
    return { f, t, w, h, drop: () => { gl.deleteFramebuffer(f); gl.deleteTexture(t); if (z) gl.deleteRenderbuffer(z); } };
  }
  function paint(pick) {
    const w = box.width, h = box.height, at = name => gl.getUniformLocation(prog, name), css = getComputedStyle(document.documentElement), H = +css.getPropertyValue('--h'), S = +css.getPropertyValue('--sat');
    const ca = Math.cos(angle), sa = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt), fit = Math.min(.97, w / h / .44 * .95);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(at('r'), false, [ca, st * sa, -ct * sa, 0, ct, st, sa, -st * ca, ct * ca]);
    gl.uniform2f(at('s'), fit * h / w, fit); gl.uniform1fv(at('lv'), [0, ...levels.map(v => v ? .15 + .85 * v : 0), 0, 0, 0, 0]); gl.uniform1f(at('pick'), pick ? 1 : 0); gl.uniform1f(at('sel'), chosen < 0 ? -9 : chosen + 1);
    for (const [name, c] of [['rest', colour(H, 5 * S, 27)], ['low', colour(H, 45 * S, 27)], ['glow', colour(H, 88 * S, 66)], ['gap', colour(H, 25 * S, 6)], ['empty', colour(H, 55 * S, 13)], ['line', colour(H, 20 * S, 91)]]) gl.uniform3fv(at(name), c);
    if (!pick) {
      if (!shape || shape.w !== w || shape.h !== h) { if (shape) shape.drop(); shape = offscreen(w, h, false); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, shape.f); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.uniform1f(at('pick'), 1);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(edge); gl.bindTexture(gl.TEXTURE_2D, shape.t);
      const wide = Math.max(1.5, h / 290); gl.uniform2f(gl.getUniformLocation(edge, 'px'), wide / w, wide / h); gl.uniform3fv(gl.getUniformLocation(edge, 'line'), colour(H, 20 * S, 91));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.uniform1f(at('pick'), 0);
    }
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  }
  function draw() {
    if (state !== 'ready' || frame) return;
    frame = requestAnimationFrame(now => {
      frame = 0;
      const step = Math.min(now - last, 100) / 1000; last = now;       // seconds since the last picture, so every device turns at the same speed
      const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(box.clientWidth * d), h = Math.round(box.clientHeight * d);
      if (!w || !h || gl.isContextLost()) return;
      if (box.width !== w || box.height !== h) { box.width = w; box.height = h; }
      let more = false;
      if (goal) { const da = goal.a - angle, dt = goal.t - tilt; if (calm.matches || Math.abs(da) + Math.abs(dt) < .01) { angle = goal.a; tilt = goal.t; goal = null; } else { const k = 1 - Math.exp(-step * 11); angle += da * k; tilt += dt * k; more = true; } }
      else if (!down && Math.abs(spin) > .05) { angle += spin * step; spin *= Math.exp(-step * 4); more = true; } else if (!down) spin = 0;
      paint(false);
      box.dataset.angle = ((angle % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)).toFixed(2);
      if (more) draw();
    });
  }
  // A still picture of the front and back, copied on to another canvas. It's drawn large and shrunk, so thin lines stay smooth. Returns false if there's nothing to show
  let taken = '';
  function snapshot(to, lv) {
    start();
    if (state === 'none' || (!state && failed)) return false;
    const d = 3, css = getComputedStyle(document.documentElement), h = Math.round(210 * d), w = Math.round(94 * d), now = [lv, d, css.getPropertyValue('--h'), css.getPropertyValue('--sat')].join();
    if (state !== 'ready' || gl.isContextLost() || now === taken) return true;
    const was = [levels, chosen, angle, tilt];
    to.width = w * 2; to.height = h; box.width = w; box.height = h;
    [FRONT, BACK].forEach((a, i) => { levels = lv; chosen = -1; angle = a; tilt = 0; paint(false); to.getContext('2d').drawImage(box, i * w, 0); });
    [levels, chosen, angle, tilt] = was; taken = now;
    draw();
    return true;
  }
  // Which muscle is under this point? The figure is drawn once in "number colours" and read back. Nearby points are tried too, for fingers
  function muscleAt(x, y) {
    if (state !== 'ready') return null;
    const w = box.width, h = box.height, d = w / box.clientWidth, px = new Uint8Array(4), hide = offscreen(w, h, true); let hit = null, inside = false;
    paint(true);
    search: for (const r of [0, 6, 11]) for (let i = 0; i < (r ? 8 : 1); i++) {
      gl.readPixels(Math.round((x + r * Math.cos(i * Math.PI / 4)) * d), Math.round(h - (y + r * Math.sin(i * Math.PI / 4)) * d), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (px[0]) inside = true;
      if (px[0] > 0 && px[0] <= MUSCLES.length) { hit = MUSCLES[px[0] - 1].id; break search; }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); hide.drop();
    draw();
    return hit || (inside ? '' : null);          // '' = a part that isn't tracked, such as a hand
  }
  const near = a => a + Math.round((angle - a) / (2 * Math.PI)) * 2 * Math.PI;       // the shortest way round
  let down = null;
  function listen() {
    box = $('figure');
    box.onpointerdown = e => { if (down || e.button > 0) return; down = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, at: performance.now() }; spin = 0; goal = null; try { box.setPointerCapture(e.pointerId); } catch (err) {} };
    box.onpointermove = e => {
      if (!down || e.pointerId !== down.id) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.hypot(e.clientX - down.x0, e.clientY - down.y0) > 7) down.moved = true;
      if (!down.moved) return;
      const t = performance.now(); angle += dx * .011; spin = Math.max(-12, Math.min(12, dx * .011 / Math.max(.008, (t - down.at) / 1000))); if (e.pointerType === 'mouse') tilt = Math.max(-.5, Math.min(.5, tilt + dy * .006));
      down.x = e.clientX; down.y = e.clientY; down.at = t; draw();
    };
    box.onpointerup = e => {
      if (!down || e.pointerId !== down.id) return;
      const was = down; down = null;
      if (was.moved) { if (calm.matches || performance.now() - was.at > 60) spin = 0; draw(); return; }
      const b = box.getBoundingClientRect(), id = muscleAt(e.clientX - b.left, e.clientY - b.top);
      if (id) pickMuscle(id); else if (id === null) pickMuscle(null);
    };
    box.onpointercancel = () => { down = null; spin = 0; };
    box.onkeydown = e => { const by = { ArrowLeft: -.35, ArrowRight: .35 }[e.key]; if (by) { e.preventDefault(); goal = { a: (goal ? goal.a : angle) + by, t: tilt }; draw(); } };
    box.addEventListener('webglcontextlost', e => { e.preventDefault(); if (state === 'ready') state = 'lost'; });
    box.addEventListener('webglcontextrestored', () => { try { build(); state = 'ready'; draw(); } catch (e) { state = ''; } });
    addEventListener('resize', draw);
  }
  return { listen, muscleAt, snapshot, redraw: () => draw(), turn: a => { spin = 0; goal = { a: near(a), t: 0 }; draw(); }, show: (l, c) => { levels = l; chosen = c; start(); draw(); } };
})();

function muscleButtons() {
  figure.listen();
  for (const b of $('fitTabs').children) b.onclick = () => { fitView = b.dataset.view; render(); };
  $('miniOpen').onclick = $('miniFigure').onclick = openMuscles;
  for (const b of $('ranges').children) b.onclick = () => { range = b.dataset.range; drawMuscles(); };
  $('turnFront').onclick = () => figure.turn(FRONT);
  $('turnBack').onclick = () => figure.turn(BACK);
  $('turnReset').onclick = () => { figure.turn(FRONT); pickMuscle(null); };
}
