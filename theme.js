// ---------- THEME. v3.09 ----------
// Runs before the page is drawn, so you never see a flash of the wrong colour.
// Your choice is kept on this device only, so your phone and laptop can look different.
const THEME = 'planner2027-theme';
// Green is the original glass look. The others share the dark look, each built from one colour
const THEMES = { Orange: '#ff7a1a', Green: '#63ffb1', Blue: '#3d9bff', Purple: '#a071ff', Pink: '#ff5fa8' };
function readTheme() {
  let t = null;
  try { t = JSON.parse(localStorage.getItem(THEME)); } catch (e) {}
  return { name: t && (THEMES[t.name] || t.name === 'Custom') ? t.name : 'Orange', custom: /^#[0-9a-f]{6}$/i.test(t?.custom) ? t.custom : '#ffc21a' };
}
function hslOf(hex) {                    // hue 0 to 360, saturation and lightness 0 to 1
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  const h = !d ? 0 : hi === r ? (g - b) / d % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function brightness(h, s, l) {           // how bright a colour looks to the eye, 0 to 1. Yellow looks far brighter than blue
  const f = n => { const k = (n + h / 30) % 12, v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
  return .2126 * f(0) + .7152 * f(8) + .0722 * f(4);
}
// The version of a colour that looks exactly this bright. This is what keeps text readable whatever colour you pick
function tone(h, s, want, alpha = 1) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (brightness(h, s, mid) < want) lo = mid; else hi = mid; }
  return `hsl(${h.toFixed(1)} ${(s * 100).toFixed(1)}% ${(lo * 100).toFixed(1)}%${alpha < 1 ? ' / ' + alpha : ''})`;
}
const PARTS_OF_THEME = ['--h', '--sat', '--bh', '--bsat', '--glow', '--hot', '--on-glow', '--pale', '--hero1', '--hero2', '--warm', '--soft', '--edge', '--halo'];
function setColours() {
  const t = readTheme(), root = document.documentElement, css = root.style;
  root.dataset.look = t.name === 'Green' ? 'glass' : 'dark';
  for (const p of PARTS_OF_THEME) css.removeProperty(p);
  if (t.name !== 'Green') {
    const [h, full] = hslOf(t.name === 'Custom' ? t.custom : THEMES[t.name]), s = Math.min(full, 1), deep = (h + 360 - 14 * s) % 360;      // "deep" leans towards red, for the gradients
    const set = { '--h': h.toFixed(1), '--sat': s.toFixed(3), '--bh': h.toFixed(1), '--bsat': s.toFixed(3),
      '--glow': tone(h, s, .37), '--hot': tone(deep, s * .95, .235), '--on-glow': tone(h, s * .6, .006), '--pale': tone(h, s, .74),
      '--hero1': tone(deep, s * .92, .098), '--hero2': tone(deep, s * .85, .022), '--warm': tone(deep, s * .8, .026), '--soft': tone(h, s * .2, .5), '--edge': tone(h, s, .37, .42), '--halo': tone(h, s, .37, .16) };
    for (const [k, v] of Object.entries(set)) css.setProperty(k, v);
  }
  const bar = document.querySelector('meta[name=theme-color]');
  if (bar) bar.content = t.name === 'Green' ? '#04150d' : '#090605';
  return t;
}
setColours();

// Changes the colours everywhere straight away
function applyTheme() {
  const t = setColours();
  figure.redraw();
  for (const b of $('swatches').children) b.setAttribute('aria-pressed', b.dataset.name === t.name);
  $('swatches').dataset.custom = t.name === 'Custom' ? 'yes' : 'no';
  $('customColour').value = t.custom;
  $('customDot').style.background = t.custom;
}
function setTheme(name, custom) {
  const t = readTheme();
  try { localStorage.setItem(THEME, JSON.stringify({ name, custom: custom || t.custom })); } catch (e) {}
  applyTheme();
}
function themeButtons() {
  for (const [name, hex] of Object.entries(THEMES)) {
    const b = btn('', '', '', () => setTheme(name)), dot = el('i');
    b.dataset.name = name; dot.style.background = `linear-gradient(135deg, ${hex}, #0b0706)`;
    b.append(dot, name); $('swatches').insertBefore(b, $('customBox'));
  }
  $('customColour').oninput = e => setTheme('Custom', e.target.value);      // changes live as you move the picker
  $('customColour').onclick = () => setTheme('Custom');
  addEventListener('storage', e => { if (e.key === THEME) applyTheme(); });
}
