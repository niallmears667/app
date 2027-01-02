// ---------- IS EVERYTHING THE SAME VERSION? v3.09 ----------
// If a slow connection mixed old and new files, this opens the planner again once the new version is ready.
// Updates also arrive by themselves while the planner is open, and wait until you're not in the middle of something.
(() => {
  const want = document.querySelector('meta[name=planner-version]')?.content, css = getComputedStyle(document.documentElement).getPropertyValue('--version').replace(/["'\s]/g, '');
  const same = typeof VERSION !== 'undefined' && VERSION === want && css === want;
  const sw = navigator.serviceWorker, tried = () => { try { return sessionStorage.getItem('planner-fixed') === want; } catch (e) { return true; } };
  let going = false;
  const reopen = () => {
    if (going) return;
    const busy = document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('.press, .lift');
    if (busy && same) return setTimeout(reopen, 3000);
    going = true; location.reload();
  };
  const fix = () => { if (tried()) return; sessionStorage.setItem('planner-fixed', want); reopen(); };
  if (!sw) { if (!same) fix(); return; }
  const had = !!sw.controller;
  sw.addEventListener('controllerchange', () => { if (had) same ? reopen() : fix(); });
  sw.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const look = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', look);
    setInterval(look, 18e5);
  }).catch(() => {});
  if (!same) setTimeout(fix, 12000);
})();
