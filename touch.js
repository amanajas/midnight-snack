/* Midnight Snack — touch controls. Wires the on-screen stick and buttons to
   window.__ms.touch, which the game reads alongside keyboard and gamepad. */
(() => {
  const coarse = (window.matchMedia && matchMedia('(pointer: coarse)').matches)
    || navigator.maxTouchPoints > 0
    || 'ontouchstart' in window;
  if (!coarse) return;

  document.body.classList.add('touch');
  const api = window.__ms;
  const T = api.touch;
  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  const playing = () => api.game.mode === 'playing';
  let stickId = null;

  function setMove(e) {
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2);
    let dy = (e.clientY - cy) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (Math.hypot(dx, dy) < 0.18) { dx = 0; dy = 0; }
    T.x = dx;
    T.y = dy;
    knob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`;
  }

  function resetStick() {
    T.x = 0;
    T.y = 0;
    knob.style.transform = 'translate(0, 0)';
    stickId = null;
  }

  stick.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stickId = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    api.ensureAudio();
    setMove(e);
  });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return;
    e.preventDefault();
    setMove(e);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(ev, (e) => { if (e.pointerId === stickId) resetStick(); });
  }

  function button(id, down, up) {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('on');
      api.ensureAudio();
      down();
    });
    const release = () => {
      el.classList.remove('on');
      if (up) up();
    };
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(ev, release);
    }
  }

  button('btn-leap', () => { if (playing()) T.leapEdge = true; });
  button('btn-knock', () => { if (playing()) T.knockEdge = true; });
  button('btn-sneak', () => { T.sneak = true; }, () => { T.sneak = false; });
  button('btn-pause', () => { api.togglePause(); });
  button('btn-fs', () => { api.toggleFullscreen(); });

  // First touch anywhere: try to enter fullscreen while we still have the gesture.
  const firstTouch = () => {
    if (!api.fullscreenElement()) api.requestFullscreen();
    window.removeEventListener('pointerdown', firstTouch, true);
  };
  window.addEventListener('pointerdown', firstTouch, true);

  function syncMenu() {
    const m = api.game.mode;
    document.body.classList.toggle('menu', m !== 'playing' && m !== 'paused');
    document.body.classList.toggle('paused', m === 'paused');
    requestAnimationFrame(syncMenu);
  }
  requestAnimationFrame(syncMenu);

  window.addEventListener('blur', resetStick);
  window.addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });
})();
