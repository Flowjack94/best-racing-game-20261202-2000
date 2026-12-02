// render.js — everything the eye sees.
//
// Camera follows the player and pulls back as speed rises; the world is
// drawn in world space (sand, canyon rock cut, asphalt, edge glow, start
// line, decorations, skid marks, particles, cars) and the interface in
// screen space (HUD, minimap, countdown, menus, results). The renderer
// also owns the skid-mark and particle lists and the screen shake, and it
// reports the clickable buttons of the current screen for input.

import { drawCar } from './car.js';
import { formatTime } from './race.js';

const W = 1280, H = 800;

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function createRenderer(canvas, track) {
  const ctx = canvas.getContext('2d');
  const r = {
    ctx, track,
    cam: { x: 0, y: 0, zoom: 0.72, shake: 0 },
    skidMarks: [],   // {x1,y1,x2,y2,a}
    particles: [],   // {x,y,vx,vy,life,max,size,color,kind}
    buttons: [],     // current screen's clickable buttons
    patterns: { sand: null, rock: null, asphalt: null },
    imagesReady: false,
    time: 0,
  };

  // Precompute the two edge polylines of the road (for the glow lines).
  const edgeL = [], edgeR = [];
  for (const p of track.points) {
    const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
    const hw = track.halfWidth - 5;
    edgeL.push([p.x + nx * hw, p.y + ny * hw]);
    edgeR.push([p.x - nx * hw, p.y - ny * hw]);
  }
  r.edgeL = edgeL; r.edgeR = edgeR;

  r.ready = (async () => {
    const [sand, rock, asphalt] = await Promise.all([
      loadImage('assets/sand.png'), loadImage('assets/rock.png'), loadImage('assets/asphalt.png'),
    ]);
    if (sand) r.patterns.sand = ctx.createPattern(sand, 'repeat');
    if (rock) r.patterns.rock = ctx.createPattern(rock, 'repeat');
    if (asphalt) r.patterns.asphalt = ctx.createPattern(asphalt, 'repeat');
    r.imagesReady = true;
  })();

  return r;
}

// Effects object handed to the car physics each frame.
export function makeFx(renderer) {
  return {
    smoke(x, y) {
      if (renderer.particles.length > 420) return;
      renderer.particles.push({ x, y, vx: (Math.random() - 0.5) * 22, vy: (Math.random() - 0.5) * 22, life: 0, max: 0.7 + Math.random() * 0.5, size: 7 + Math.random() * 7, color: '200,200,205', kind: 'smoke' });
    },
    dust(x, y) {
      if (renderer.particles.length > 420) return;
      renderer.particles.push({ x, y, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40 - 8, life: 0, max: 0.5 + Math.random() * 0.4, size: 6 + Math.random() * 8, color: '198,148,92', kind: 'smoke' });
    },
    spark(x, y) {
      if (renderer.particles.length > 420) return;
      for (let i = 0; i < 3; i++) {
        renderer.particles.push({ x, y, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.5) * 260, life: 0, max: 0.25 + Math.random() * 0.2, size: 1.6 + Math.random() * 1.6, color: '255,190,60', kind: 'spark' });
      }
    },
    skid(x1, y1, x2, y2) {
      renderer.skidMarks.push({ x1, y1, x2, y2, a: 0.55 });
      if (renderer.skidMarks.length > 900) renderer.skidMarks.splice(0, renderer.skidMarks.length - 900);
    },
    shake(amount) {
      renderer.cam.shake = Math.min(9, renderer.cam.shake + amount);
    },
  };
}

function tracePath(ctx, pts, close) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

function drawWorld(r, player, dt) {
  const ctx = r.ctx, track = r.track;
  const cam = r.cam;
  // Camera: follow the player, ease, pull back with speed.
  const speedNorm = Math.min(1, Math.abs(player.speed) / 640);
  const targetZoom = 0.78 - speedNorm * 0.17;
  cam.zoom += (targetZoom - cam.zoom) * Math.min(1, dt * 2.2);
  cam.x += (player.x - cam.x) * Math.min(1, dt * 5);
  cam.y += (player.y - cam.y) * Math.min(1, dt * 5);
  cam.shake *= Math.exp(-dt * 7);
  const shx = (Math.random() - 0.5) * cam.shake;
  const shy = (Math.random() - 0.5) * cam.shake;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x + shx, -cam.y + shy);

  // Visible world rect, for culling.
  const vw = W / cam.zoom, vh = H / cam.zoom;
  const vx0 = cam.x - vw / 2 - 60, vy0 = cam.y - vh / 2 - 60;

  // 1. Desert floor.
  ctx.fillStyle = r.patterns.sand || '#c6945c';
  ctx.fillRect(vx0, vy0, vw + 120, vh + 120);

  // 2. Canyon cut: rock band along the road.
  const centre = track.points.map((p) => [p.x, p.y]);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  tracePath(ctx, centre, true);
  ctx.strokeStyle = r.patterns.rock || '#7a4a28';
  ctx.lineWidth = (track.halfWidth + 34) * 2;
  ctx.stroke();

  // 3. Asphalt.
  tracePath(ctx, centre, true);
  ctx.strokeStyle = r.patterns.asphalt || '#2b2b30';
  ctx.lineWidth = track.halfWidth * 2;
  ctx.stroke();

  // 4. Edge glow (ember orange) + centre dashes.
  ctx.strokeStyle = 'rgba(255,122,60,0.85)';
  ctx.lineWidth = 3;
  tracePath(ctx, r.edgeL, true); ctx.stroke();
  tracePath(ctx, r.edgeR, true); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  tracePath(ctx, centre, true); ctx.stroke();
  ctx.setLineDash([]);

  // 5. Start/finish checker band at sample 0.
  drawStartLine(ctx, track);

  // 6. Decorations in view.
  drawDecorations(ctx, r, vx0, vy0, vw, vh);

  // 7. Skid marks (fade slowly).
  ctx.lineCap = 'round';
  for (const s of r.skidMarks) {
    ctx.strokeStyle = `rgba(12,12,14,${s.a})`;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
  }

  // 8. Particles.
  for (const p of r.particles) {
    const t = p.life / p.max;
    if (p.kind === 'spark') {
      ctx.fillStyle = `rgba(${p.color},${1 - t})`;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    } else {
      ctx.fillStyle = `rgba(${p.color},${0.34 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 + t * 1.8), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 9. Cars (player last, on top).
  const cars = r._cars || [];
  const sorted = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of sorted) drawCar(ctx, car);

  // 10. Floodlight glow (additive, night feel).
  ctx.globalCompositeOperation = 'lighter';
  for (const d of track.decorations) {
    if (d.kind !== 'light') continue;
    if (d.x < vx0 || d.x > vx0 + vw || d.y < vy0 || d.y > vy0 + vh) continue;
    const g = ctx.createRadialGradient(d.x, d.y - 30, 4, d.x, d.y - 30, 150);
    g.addColorStop(0, 'rgba(255,220,140,0.20)');
    g.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(d.x, d.y - 30, 150, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  // 11. Speed lines at high speed (screen space).
  if (speedNorm > 0.55) {
    const a = (speedNorm - 0.55) * 0.5;
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.lineWidth = 2;
    const cx = W / 2, cy = H / 2;
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + r.time * 0.4;
      const r1 = 330 + (i * 37) % 90, r2 = r1 + 26 + speedNorm * 46;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1 * 0.8);
      ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2 * 0.8);
      ctx.stroke();
    }
  }

  // 12. Night vignette.
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(5,3,10,0)');
  vg.addColorStop(1, 'rgba(5,3,10,0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawStartLine(ctx, track) {
  const p = track.points[0];
  const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
  const hw = track.halfWidth;
  const rows = 2, cols = 12;
  const cellW = (hw * 2) / cols, cellH = 16;
  for (let rr = 0; rr < rows; rr++) {
    for (let cc = 0; cc < cols; cc++) {
      const along = (rr - 0.5) * cellH;
      const across = -hw + cc * cellW;
      const cx = p.x + Math.cos(p.angle) * along + nx * (across + cellW / 2);
      const cy = p.y + Math.sin(p.angle) * along + ny * (across + cellW / 2);
      ctx.fillStyle = (rr + cc) % 2 === 0 ? '#f5f5f5' : '#111114';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(p.angle);
      ctx.fillRect(-cellH / 2, -cellW / 2, cellH, cellW);
      ctx.restore();
    }
  }
}

function drawDecorations(ctx, r, vx0, vy0, vw, vh) {
  for (const d of r.track.decorations) {
    if (d.x < vx0 || d.x > vx0 + vw || d.y < vy0 || d.y > vy0 + vh) continue;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.r);
    ctx.scale(d.s, d.s);
    if (d.kind === 'cactus') {
      ctx.strokeStyle = '#2e7d4f'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-11, -16); ctx.lineTo(-11, -26); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(11, -22); ctx.lineTo(11, -30); ctx.stroke();
      ctx.fillStyle = '#ff5a7a';
      ctx.beginPath(); ctx.arc(0, -36, 3.4, 0, Math.PI * 2); ctx.fill();
    } else if (d.kind === 'rock') {
      ctx.fillStyle = '#8a6a52';
      ctx.beginPath();
      ctx.moveTo(-16, 6); ctx.lineTo(-9, -12); ctx.lineTo(4, -16); ctx.lineTo(15, -4); ctx.lineTo(12, 8); ctx.lineTo(-6, 10);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#a8846a';
      ctx.beginPath(); ctx.moveTo(-9, -12); ctx.lineTo(4, -16); ctx.lineTo(8, -6); ctx.lineTo(-4, -4); ctx.closePath(); ctx.fill();
    } else if (d.kind === 'tires') {
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = '#151517';
        ctx.beginPath(); ctx.arc((i - 1) * 13, 0, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3a3a40';
        ctx.beginPath(); ctx.arc((i - 1) * 13, 0, 4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (d.kind === 'bush') {
      ctx.fillStyle = '#4a6b35';
      ctx.beginPath(); ctx.arc(-7, 0, 9, 0, Math.PI * 2); ctx.arc(5, -4, 11, 0, Math.PI * 2); ctx.arc(9, 3, 7, 0, Math.PI * 2); ctx.fill();
    } else if (d.kind === 'bones') {
      ctx.strokeStyle = '#e8ddc4'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-12, 4); ctx.lineTo(10, -6); ctx.stroke();
      ctx.beginPath(); ctx.arc(12, -7, 4, 0, Math.PI * 2); ctx.stroke();
    } else if (d.kind === 'light') {
      ctx.strokeStyle = '#2c2c34'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -52); ctx.stroke();
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath(); ctx.arc(0, -54, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,233,168,0.25)';
      ctx.beginPath(); ctx.arc(0, -54, 12, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

// --- HUD -----------------------------------------------------------------

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(8,6,14,0.72)';
  ctx.strokeStyle = 'rgba(255,122,60,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill(); ctx.stroke();
}

function drawHUD(r, race, pos) {
  const ctx = r.ctx;
  const player = race.player;
  const speedKmh = Math.round(Math.abs(player.speed) * 0.42);
  const lapLabel = player.finished ? race.laps : Math.min(player.lap, race.laps);

  // Top-left: lap / position / time.
  panel(ctx, 16, 16, 250, 108);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffd23e';
  ctx.font = '800 30px "Arial Black", Arial, sans-serif';
  ctx.fillText(`LAP ${lapLabel}/${race.laps}`, 30, 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px "Arial Black", Arial, sans-serif';
  ctx.fillText(`POS ${pos}/6`, 30, 80);
  ctx.fillStyle = '#c9c9d4';
  ctx.font = '600 15px Arial, sans-serif';
  ctx.fillText(`TIME ${formatTime(race.raceTime)}`, 30, 104);
  ctx.fillText(`BEST ${formatTime(player.bestLap)}`, 148, 104);

  // Top-right: speed.
  panel(ctx, W - 216, 16, 200, 108);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 52px "Arial Black", Arial, sans-serif';
  ctx.fillText(`${speedKmh}`, W - 44, 66);
  ctx.fillStyle = '#ff7a3c';
  ctx.font = '700 15px Arial, sans-serif';
  ctx.fillText('km/h', W - 44, 90);
  // Speed bar.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(W - 186, 100, 140, 6);
  ctx.fillStyle = '#ff5a2a';
  ctx.fillRect(W - 186, 100, 140 * Math.min(1, Math.abs(player.speed) / 680), 6);
  ctx.textAlign = 'left';

  // Bottom-left hints.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '600 13px Arial, sans-serif';
  ctx.fillText('P pause · R restart · M mute · Space handbrake', 18, H - 16);

  // Off-track warning.
  if (player.offTrack && race.state === 'racing') {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb03a';
    ctx.font = '800 22px "Arial Black", Arial, sans-serif';
    ctx.fillText('OFF TRACK — SAND SLOWS YOU DOWN', W / 2, 158);
    ctx.textAlign = 'left';
  }

  drawMinimap(r, race);
}

function drawMinimap(r, race) {
  const ctx = r.ctx;
  const b = race.track.bounds;
  const mw = 210, mh = 148, mx = W - mw - 16, my = H - mh - 16;
  panel(ctx, mx, my, mw, mh);
  const sx = (mw - 24) / (b.maxX - b.minX);
  const sy = (mh - 24) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = mx + 12 + ((mw - 24) - (b.maxX - b.minX) * s) / 2;
  const oy = my + 12 + ((mh - 24) - (b.maxY - b.minY) * s) / 2;
  const px = (x) => ox + (x - b.minX) * s;
  const py = (y) => oy + (y - b.minY) * s;

  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  race.track.points.forEach((p, i) => {
    if (i % 3 !== 0) return;
    if (i === 0) ctx.moveTo(px(p.x), py(p.y));
    else ctx.lineTo(px(p.x), py(p.y));
  });
  ctx.closePath(); ctx.stroke();
  // Start line tick.
  const s0 = race.track.points[0];
  ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(px(s0.x) - 5, py(s0.y)); ctx.lineTo(px(s0.x) + 5, py(s0.y)); ctx.stroke();
  // Cars.
  for (const car of race.cars) {
    ctx.fillStyle = car.isPlayer ? '#ffffff' : car.def.color;
    ctx.beginPath(); ctx.arc(px(car.x), py(car.y), car.isPlayer ? 4.5 : 3.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '700 11px Arial, sans-serif';
  ctx.fillText('EMBERLINE CANYON', mx + 10, my + 14);
}

// --- countdown / messages -------------------------------------------------

function drawCountdown(r, race) {
  const ctx = r.ctx;
  const step = race.countdownStep;
  ctx.textAlign = 'center';
  if (step < 3) {
    const lit = 3 - step;
    for (let i = 0; i < 3; i++) {
      const x = W / 2 + (i - 1) * 78;
      ctx.fillStyle = i < lit ? '#ff2e2e' : 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.arc(x, 130, 30, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2; ctx.stroke();
      if (i < lit) {
        ctx.fillStyle = 'rgba(255,46,46,0.25)';
        ctx.beginPath(); ctx.arc(x, 130, 44, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else {
    ctx.fillStyle = '#37e08b';
    ctx.font = '900 84px "Arial Black", Arial, sans-serif';
    ctx.fillText('GO!', W / 2, 170);
  }
  ctx.textAlign = 'left';
}

function drawCentreMessage(r, race) {
  if (!race.message || race.messageT <= 0) return;
  const ctx = r.ctx;
  const a = Math.min(1, race.messageT);
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(255,210,62,${a})`;
  ctx.font = '900 44px "Arial Black", Arial, sans-serif';
  ctx.fillText(race.message, W / 2, 250);
  ctx.textAlign = 'left';
}

// --- screens ---------------------------------------------------------------

function drawButton(ctx, b, selected) {
  ctx.fillStyle = b.danger ? 'rgba(255,46,46,0.85)' : selected ? '#ff5a2a' : 'rgba(255,255,255,0.14)';
  ctx.strokeStyle = selected ? '#ffd23e' : 'rgba(255,255,255,0.35)';
  ctx.lineWidth = selected ? 2 : 1;
  ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

function drawCarCard(ctx, def, x, y, w, h, selected, stats) {
  ctx.fillStyle = selected ? 'rgba(255,90,42,0.20)' : 'rgba(8,6,14,0.72)';
  ctx.strokeStyle = selected ? '#ffd23e' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = selected ? 3 : 1;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill(); ctx.stroke();
  // Mini car, drawn big.
  ctx.save();
  ctx.translate(x + w / 2, y + 78);
  ctx.scale(2.1, 2.1);
  ctx.rotate(-0.12);
  const fake = { x: 0, y: 0, angle: 0, def, steerVis: 0, isPlayer: false };
  drawCar(ctx, fake);
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = def.color;
  ctx.font = '800 22px "Arial Black", Arial, sans-serif';
  ctx.fillText(def.name, x + w / 2, y + 138);
  ctx.fillStyle = '#c9c9d4';
  ctx.font = '600 13px Arial, sans-serif';
  ctx.fillText(def.tagline, x + w / 2, y + 160);
  // Stat bars: speed / grip / accel.
  const bars = [
    ['TOP SPEED', def.topSpeed / 700],
    ['GRIP', def.grip / 10],
    ['ACCEL', def.accel / 500],
  ];
  bars.forEach(([label, v], i) => {
    const by = y + 178 + i * 22;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '700 11px Arial, sans-serif';
    ctx.fillText(label, x + 18, by + 4);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x + 104, by - 3, w - 124, 8);
    ctx.fillStyle = def.color;
    ctx.fillRect(x + 104, by - 3, (w - 124) * v, 8);
  });
  ctx.textAlign = 'left';
  if (selected) {
    ctx.fillStyle = '#ffd23e';
    ctx.font = '800 14px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('▼ SELECTED', x + w / 2, y + h - 12);
    ctx.textAlign = 'left';
  }
}

export function render(r, view) {
  const ctx = r.ctx;
  const { race, screen, selectedCar, pos } = view;
  r.time += view.dt;
  r._cars = race.cars;

  // Update particles + skid fade.
  for (const p of r.particles) {
    p.life += view.dt;
    p.x += p.vx * view.dt; p.y += p.vy * view.dt;
    p.vx *= Math.exp(-view.dt * 2); p.vy *= Math.exp(-view.dt * 2);
  }
  r.particles = r.particles.filter((p) => p.life < p.max);
  for (const s of r.skidMarks) s.a = Math.max(0.12, s.a - view.dt * 0.02);

  // Title screen: slow cinematic pan along the track behind the menu.
  if (screen === 'title') {
    const t = r.time * 0.05;
    const idx = Math.floor(t * 40) % race.track.sampleCount;
    const p = race.track.points[idx];
    const ghost = { ...race.player, x: p.x, y: p.y, angle: p.angle, speed: 300 };
    drawWorld(r, ghost, view.dt);
  } else {
    drawWorld(r, race.player, view.dt);
  }

  r.buttons = [];
  if (screen === 'title') {
    // Dim the world a touch so the menu reads.
    ctx.fillStyle = 'rgba(5,3,10,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff5a2a';
    ctx.font = '900 76px "Arial Black", Arial, sans-serif';
    ctx.fillText('EMBERLINE GP', W / 2, 108);
    ctx.fillStyle = '#ffd23e';
    ctx.font = '800 21px Arial, sans-serif';
    ctx.fillText('NIGHT DESERT CANYON GRAND PRIX  ·  3 LAPS  ·  6 CARS', W / 2, 140);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 15px Arial, sans-serif';
    ctx.fillText('Pick your car — each one drives the same corners differently.', W / 2, 168);
    ctx.textAlign = 'left';

    const cardW = 300, cardH = 268, gap = 28;
    const x0 = (W - (cardW * 3 + gap * 2)) / 2;
    const y0 = 196;
    const { CAR_DEFS } = view;
    CAR_DEFS.forEach((def, i) => {
      drawCarCard(ctx, def, x0 + i * (cardW + gap), y0, cardW, cardH, i === selectedCar);
    });
    const startBtn = { x: W / 2 - 170, y: 500, w: 340, h: 62, label: 'START RACE', id: 'start' };
    drawButton(ctx, startBtn, true);
    r.buttons.push(startBtn);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = '600 15px Arial, sans-serif';
    ctx.fillText('Arrows / WASD drive · Space handbrake · P pause · R restart · M mute', W / 2, 600);
    ctx.fillText('or press ENTER to race. First across the line after 3 laps wins.', W / 2, 624);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '600 13px Arial, sans-serif';
    ctx.fillText('An original game. No network, no account, no download — just drive.', W / 2, 664);
    ctx.textAlign = 'left';
    // Clickable car cards.
    CAR_DEFS.forEach((def, i) => {
      r.buttons.push({ x: x0 + i * (cardW + gap), y: y0, w: cardW, h: cardH, label: '', id: `car-${i}` });
    });
  } else if (screen === 'paused') {
    ctx.fillStyle = 'rgba(5,3,10,0.66)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 64px "Arial Black", Arial, sans-serif';
    ctx.fillText('PAUSED', W / 2, 240);
    ctx.textAlign = 'left';
    const btns = [
      { x: W / 2 - 170, y: 300, w: 340, h: 56, label: 'RESUME', id: 'resume' },
      { x: W / 2 - 170, y: 372, w: 340, h: 56, label: 'RESTART RACE', id: 'restart' },
      { x: W / 2 - 170, y: 444, w: 340, h: 56, label: 'CHANGE CAR', id: 'quit' },
    ];
    for (const b of btns) drawButton(ctx, b, false);
    r.buttons.push(...btns);
  } else if (screen === 'results') {
    drawHUD(r, race, pos);
    ctx.fillStyle = 'rgba(5,3,10,0.6)';
    ctx.fillRect(0, 0, W, H);
    const results = race.results;
    const pw = 640, ph = 120 + results.length * 44 + 96;
    const px = (W - pw) / 2, py = (H - ph) / 2;
    panel(ctx, px, py, pw, ph);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = '900 40px "Arial Black", Arial, sans-serif';
    ctx.fillText('RACE COMPLETE', W / 2, py + 56);
    const myRow = results.findIndex((rr) => rr.car.isPlayer);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 20px Arial, sans-serif';
    ctx.fillText(myRow === 0 ? 'YOU WIN THE EMBERLINE GP!' : `You finished P${myRow + 1} of 6`, W / 2, py + 88);
    ctx.textAlign = 'left';
    ctx.font = '700 16px Arial, sans-serif';
    results.forEach((rr, i) => {
      const ry = py + 118 + i * 44;
      ctx.fillStyle = rr.car.isPlayer ? '#ffd23e' : 'rgba(255,255,255,0.85)';
      ctx.fillText(`${i + 1}`, px + 28, ry);
      ctx.fillStyle = rr.car.def.color;
      ctx.fillRect(px + 56, ry - 12, 14, 14);
      ctx.fillStyle = rr.car.isPlayer ? '#ffffff' : 'rgba(255,255,255,0.85)';
      ctx.fillText(rr.name, px + 82, ry);
      ctx.fillText(formatTime(rr.totalTime), px + 300, ry);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText(`best ${formatTime(rr.bestLap)}`, px + 450, ry);
    });
    const againBtn = { x: W / 2 - 260, y: py + ph - 66, w: 240, h: 48, label: 'RACE AGAIN', id: 'again' };
    const carBtn = { x: W / 2 + 20, y: py + ph - 66, w: 240, h: 48, label: 'CHANGE CAR', id: 'quit' };
    drawButton(ctx, againBtn, true);
    drawButton(ctx, carBtn, false);
    r.buttons.push(againBtn, carBtn);
  } else {
    // countdown / racing
    drawHUD(r, race, pos);
    if (screen === 'countdown') drawCountdown(r, race);
    drawCentreMessage(r, race);
  }
}
