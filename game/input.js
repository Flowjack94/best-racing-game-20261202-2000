// input.js — keyboard + mouse, one place.
//
// Keyboard: arrows / WASD drive, Space handbrake, P or Esc pause,
// R restart, M mute, Enter confirms. Mouse: clicks on canvas buttons
// (menus, car select, results). Clicks are reported in canvas pixels
// (1280x800 space) whatever the page scale, and consumed once.

export function createInput(canvas) {
  const keys = {};
  const pressed = new Set();
  const clicks = [];

  function canvasPos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (canvas.width / r.width),
      y: (e.clientY - r.top) * (canvas.height / r.height),
    };
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!keys[e.code]) pressed.add(e.code);
    keys[e.code] = true;
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => {
    for (const k of Object.keys(keys)) keys[k] = false;
  });
  canvas.addEventListener('mousedown', (e) => {
    clicks.push(canvasPos(e));
  });

  function down(...codes) { return codes.some((c) => !!keys[c]); }

  return {
    // Held keys.
    down,
    // True only on the frame the key went down.
    wasPressed(code) { return pressed.has(code); },
    endFrame() { pressed.clear(); },
    // Driving input in one object for the car physics.
    drive() {
      return {
        throttle: down('ArrowUp', 'KeyW') ? 1 : 0,
        brake: down('ArrowDown', 'KeyS') ? 1 : 0,
        steer: (down('ArrowLeft', 'KeyA') ? -1 : 0) + (down('ArrowRight', 'KeyD') ? 1 : 0),
        handbrake: down('Space'),
      };
    },
    // Mouse clicks since last frame, in canvas pixels.
    consumeClicks() { return clicks.splice(0, clicks.length); },
  };
}

// Rectangular button helper used by the menus: {x, y, w, h, label, onClick}.
export function hitButton(buttons, x, y) {
  for (const b of buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}
