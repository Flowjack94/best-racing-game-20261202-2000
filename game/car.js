// car.js — the cars: definitions, arcade physics, drawing.
//
// Physics model: a velocity vector split into forward and lateral parts
// every step. Throttle and brake act on the forward part; grip bleeds the
// lateral part away. The handbrake (Space) drops grip hard, so the tail
// steps out and the car drifts — tyre smoke and skid marks follow from
// the lateral slip this produces. Sand off the asphalt caps speed and
// drags; the canyon wall clamps position and kills outward velocity.
//
// Three cars, three ways to drive the same corners:
//   VORTEX GT   — balanced, the all-rounder.
//   DUNE FALCON — glued down, brakes latest, lower top speed.
//   EMBER DRIFT — fastest in a straight line, loose at the limit.

export const CAR_DEFS = [
  {
    id: 'vortex', name: 'VORTEX GT', tagline: 'Balanced · the all-rounder',
    topSpeed: 640, accel: 430, brake: 780, grip: 7.6, steer: 2.75,
    color: '#ff5a2a', dark: '#a32c0d', accent: '#ffd23e', shape: 'gt',
    blurb: 'Even everywhere. Brake late, carry speed, no surprises.',
  },
  {
    id: 'falcon', name: 'DUNE FALCON', tagline: 'Grip · brakes latest',
    topSpeed: 598, accel: 475, brake: 860, grip: 9.8, steer: 3.05,
    color: '#17c2b8', dark: '#0a6e68', accent: '#eafff6', shape: 'falcon',
    blurb: 'Stuck to the asphalt. Slowest on the straight, fastest in.',
  },
  {
    id: 'ember', name: 'EMBER DRIFT', tagline: 'Drift · fastest flat out',
    topSpeed: 682, accel: 405, brake: 700, grip: 5.0, steer: 2.45,
    color: '#a55cff', dark: '#5b21a8', accent: '#ff7ad9', shape: 'drift',
    blurb: 'A rocket that wants to go sideways. Tame it and it flies.',
  },
];

const CAR_LENGTH = 46;
const CAR_WIDTH = 22;

export function createCar(def, index, isPlayer) {
  return {
    def, index, isPlayer,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0,
    speed: 0,           // signed forward speed, px/s
    lateralSlip: 0,     // lateral speed, px/s (drives smoke + skids)
    steerVis: 0,        // smoothed visual steering for the wheels
    offTrack: false,
    scraping: false,
    drifting: false,
    sampleIndex: 0,
    lapDist: 0,         // distance along the loop this lap, px
    lap: 1,
    checkpoints: 0,     // bitmask of the 3 mid-lap gates passed
    progress: 0,        // (lap-1) * trackLength + lapDist, for ranking
    finished: false,
    finishTime: 0,
    lapTimes: [],
    lapStart: 0,
    bestLap: 0,
    lastLapTime: 0,
  };
}

export function placeCarOnTrack(car, track, lapDist, lateral) {
  const { point } = sampleAtTrack(track, lapDist);
  const nx = Math.cos(point.angle + Math.PI / 2);
  const ny = Math.sin(point.angle + Math.PI / 2);
  car.x = point.x + nx * (lateral || 0);
  car.y = point.y + ny * (lateral || 0);
  car.angle = point.angle;
  car.vx = 0; car.vy = 0; car.speed = 0; car.lateralSlip = 0;
  car.sampleIndex = indexAtDist(track, lapDist);
  car.lapDist = lapDist;
}

function sampleAtTrack(track, dist) {
  const d = ((dist % track.length) + track.length) % track.length;
  const step = track.length / track.sampleCount;
  const i = Math.floor(d / step) % track.sampleCount;
  return { point: track.points[i], index: i };
}

function indexAtDist(track, dist) {
  const d = ((dist % track.length) + track.length) % track.length;
  const step = track.length / track.sampleCount;
  return Math.floor(d / step) % track.sampleCount;
}

// One physics step. `input` = {throttle 0..1, brake 0..1, steer -1..1,
// handbrake bool}. `fx` collects effects for the renderer/audio:
// {smoke(x,y), spark(x,y), skid(x1,y1,x2,y2), shake(amount)}.
export function updateCar(car, input, dt, track, fx) {
  const def = car.def;

  // 1. Split the world velocity into forward / lateral in the current frame.
  let fxDir = Math.cos(car.angle), fyDir = Math.sin(car.angle);
  let rxDir = -fyDir, ryDir = fxDir;
  let fwd = car.vx * fxDir + car.vy * fyDir;
  let lat = car.vx * rxDir + car.vy * ryDir;

  // 2. Steering rotates the heading. The velocity vector does NOT rotate
  //    with it — that mismatch is what creates lateral slip (drift).
  const speedAbs0 = Math.abs(fwd);
  const steerAuthority = Math.min(1, speedAbs0 / 130) * (1 / (1 + speedAbs0 / 620));
  const yaw = input.steer * def.steer * steerAuthority * (fwd < 0 ? -1 : 1);
  car.angle += yaw * dt;
  car.steerVis += (input.steer - car.steerVis) * Math.min(1, dt * 10);

  // 3. Re-split the SAME world velocity in the new heading frame: any
  //    velocity that no longer points where the nose points is lateral slip.
  fxDir = Math.cos(car.angle); fyDir = Math.sin(car.angle);
  rxDir = -fyDir; ryDir = fxDir;
  fwd = car.vx * fxDir + car.vy * fyDir;
  lat = car.vx * rxDir + car.vy * ryDir;

  // 4. Longitudinal: throttle / brake / drag on the forward part.
  const offTrack = car.offTrack;
  const top = def.topSpeed * (offTrack ? 0.46 : 1);
  if (input.throttle > 0 && fwd < top) {
    fwd += def.accel * input.throttle * (offTrack ? 0.45 : 1) * dt;
    if (fwd > top) fwd = top;
  }
  if (input.brake > 0) {
    if (fwd > 8) fwd -= def.brake * input.brake * dt;
    else fwd -= 190 * input.brake * dt; // reverse, capped below
    if (fwd < -170) fwd = -170;
  }
  fwd -= fwd * (offTrack ? 0.9 : 0.12) * dt;
  if (input.throttle <= 0 && input.brake <= 0) fwd -= fwd * 0.55 * dt;

  // 5. Lateral grip bleeds slip away; the handbrake drops grip hard, so
  //    the tail steps out and stays out. Drifting scrubs forward speed.
  const speedAbs = Math.abs(fwd);
  const grip = input.handbrake ? def.grip * 0.32 : def.grip;
  lat *= Math.exp(-grip * dt);
  if (input.handbrake && speedAbs > 200) fwd -= fwd * 0.25 * dt;

  // 6. Recompose the world velocity from the new forward / lateral parts.
  car.vx = fxDir * fwd + rxDir * lat;
  car.vy = fyDir * fwd + ryDir * lat;
  car.speed = fwd;
  car.lateralSlip = lat;

  const prevX = car.x, prevY = car.y;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // --- track position: nearest sample, lateral offset, walls ---
  const near = nearestIndexLocal(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = near.index;
  const step = track.length / track.sampleCount;
  car.lapDist = near.index * step;
  const p = track.points[near.index];
  const nx = Math.cos(p.angle + Math.PI / 2), ny = Math.sin(p.angle + Math.PI / 2);
  const latOff = (car.x - p.x) * nx + (car.y - p.y) * ny;
  const absOff = Math.abs(latOff);

  car.offTrack = absOff > track.halfWidth;
  car.scraping = false;
  const wallAt = track.halfWidth + 15;
  if (absOff > wallAt) {
    // Clamp to the wall, kill the outward velocity, lose speed, spark.
    const sign = latOff > 0 ? 1 : -1;
    car.x = p.x + nx * wallAt * sign;
    car.y = p.y + ny * wallAt * sign;
    const outV = car.vx * nx + car.vy * ny;
    if (outV * sign > 0) {
      car.vx -= nx * outV;
      car.vy -= ny * outV;
      car.vx *= 0.82; car.vy *= 0.82;
      car.speed *= 0.62;
    }
    car.scraping = true;
    if (fx && speedAbs > 120) {
      fx.spark(car.x + nx * 14 * sign, car.y + ny * 14 * sign);
      fx.shake(Math.min(7, speedAbs / 90));
    }
  }

  // --- drift feel: smoke + skid marks from the rear wheels ---
  car.drifting = Math.abs(lat) > 130 && speedAbs > 170;
  if (fx && car.drifting) {
    const bx = car.x - fxDir * 16, by = car.y - fyDir * 16;
    fx.smoke(bx + rxDir * 8, by + ryDir * 8);
    fx.smoke(bx - rxDir * 8, by - ryDir * 8);
    fx.skid(prevX - fxDir * 16 + rxDir * 8, prevY - fyDir * 16 + ryDir * 8, bx + rxDir * 8, by + ryDir * 8);
    fx.skid(prevX - fxDir * 16 - rxDir * 8, prevY - fyDir * 16 - ryDir * 8, bx - rxDir * 8, by - ryDir * 8);
  }
  if (fx && car.offTrack && speedAbs > 140) {
    fx.dust(car.x - fxDir * 18, car.y - fyDir * 18);
  }
}

function nearestIndexLocal(track, x, y, hint) {
  const N = track.sampleCount, W = 70;
  let best = hint, bestD = Infinity;
  for (let k = -W; k <= W; k++) {
    const i = (hint + k + N) % N;
    const p = track.points[i];
    const dx = p.x - x, dy = p.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best };
}

// --- drawing: three silhouettes, one painter each ---------------

function drawWheels(ctx, def, steerVis) {
  ctx.fillStyle = '#0c0c0e';
  const w = 11, h = 6.5;
  const spots = [[13, -13, steerVis], [13, 13, steerVis], [-14, -13, 0], [-14, 13, 0]];
  for (const [wx, wy, st] of spots) {
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(st * 0.32);
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

function drawGtBody(ctx, def) {
  ctx.fillStyle = def.dark;
  ctx.beginPath();
  ctx.moveTo(23, 0); ctx.lineTo(16, -9); ctx.lineTo(-6, -11);
  ctx.lineTo(-20, -8); ctx.lineTo(-23, -4); ctx.lineTo(-23, 4);
  ctx.lineTo(-20, 8); ctx.lineTo(-6, 11); ctx.lineTo(16, 9);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = def.color;
  ctx.beginPath();
  ctx.moveTo(21, 0); ctx.lineTo(14, -7.5); ctx.lineTo(-6, -9.5);
  ctx.lineTo(-18, -7); ctx.lineTo(-21, -3.5); ctx.lineTo(-21, 3.5);
  ctx.lineTo(-18, 7); ctx.lineTo(-6, 9.5); ctx.lineTo(14, 7.5);
  ctx.closePath(); ctx.fill();
  // Cabin + stripe.
  ctx.fillStyle = '#101018';
  ctx.beginPath();
  ctx.moveTo(8, -6); ctx.lineTo(-4, -6.5); ctx.lineTo(-9, -4);
  ctx.lineTo(-9, 4); ctx.lineTo(-4, 6.5); ctx.lineTo(8, 6);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = def.accent;
  ctx.fillRect(10, -1.4, 12, 2.8);
  ctx.fillRect(-21, -1.4, 5, 2.8);
  // Headlight glow.
  ctx.fillStyle = 'rgba(255,244,180,0.9)';
  ctx.fillRect(20, -6, 2.5, 3); ctx.fillRect(20, 3, 2.5, 3);
}

function drawFalconBody(ctx, def) {
  // Open-wheel single-seater: narrow nose, exposed wheels, wide rear wing.
  ctx.fillStyle = def.dark;
  ctx.beginPath();
  ctx.moveTo(24, 0); ctx.lineTo(14, -5); ctx.lineTo(-8, -6);
  ctx.lineTo(-20, -8); ctx.lineTo(-22, -4); ctx.lineTo(-22, 4);
  ctx.lineTo(-20, 8); ctx.lineTo(-8, 6); ctx.lineTo(14, 5);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = def.color;
  ctx.beginPath();
  ctx.moveTo(23, 0); ctx.lineTo(13, -4); ctx.lineTo(-8, -5);
  ctx.lineTo(-19, -6.5); ctx.lineTo(-20, -3); ctx.lineTo(-20, 3);
  ctx.lineTo(-19, 6.5); ctx.lineTo(-8, 5); ctx.lineTo(13, 4);
  ctx.closePath(); ctx.fill();
  // Rear wing.
  ctx.fillStyle = def.dark;
  ctx.fillRect(-24, -10, 4, 20);
  ctx.fillStyle = def.accent;
  ctx.fillRect(-24, -10, 1.6, 20);
  // Cockpit + halo.
  ctx.fillStyle = '#101018';
  ctx.beginPath(); ctx.ellipse(-2, 0, 7, 4.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = def.accent; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(-2, 0, 8.4, 6, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,244,180,0.9)';
  ctx.fillRect(21, -3.4, 2.4, 2.4); ctx.fillRect(21, 1, 2.4, 2.4);
}

function drawDriftBody(ctx, def) {
  // Long-tail coupe: stretched nose, flared arches, big spoiler.
  ctx.fillStyle = def.dark;
  ctx.beginPath();
  ctx.moveTo(26, 0); ctx.lineTo(18, -8); ctx.lineTo(-2, -11);
  ctx.lineTo(-18, -10); ctx.lineTo(-25, -6); ctx.lineTo(-25, 6);
  ctx.lineTo(-18, 10); ctx.lineTo(-2, 11); ctx.lineTo(18, 8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = def.color;
  ctx.beginPath();
  ctx.moveTo(24, 0); ctx.lineTo(16, -6.5); ctx.lineTo(-2, -9.5);
  ctx.lineTo(-17, -8.5); ctx.lineTo(-23, -5); ctx.lineTo(-23, 5);
  ctx.lineTo(-17, 8.5); ctx.lineTo(-2, 9.5); ctx.lineTo(16, 6.5);
  ctx.closePath(); ctx.fill();
  // Twin stripes down the bonnet.
  ctx.fillStyle = def.accent;
  ctx.fillRect(4, -5.5, 18, 2.2); ctx.fillRect(4, 3.3, 18, 2.2);
  // Cabin glass.
  ctx.fillStyle = '#101018';
  ctx.beginPath();
  ctx.moveTo(2, -6.5); ctx.lineTo(-10, -7); ctx.lineTo(-14, -4);
  ctx.lineTo(-14, 4); ctx.lineTo(-10, 7); ctx.lineTo(2, 6.5);
  ctx.closePath(); ctx.fill();
  // Spoiler.
  ctx.fillStyle = def.dark;
  ctx.fillRect(-27, -11, 3.4, 22);
  ctx.fillStyle = def.accent;
  ctx.fillRect(-27, -11, 1.4, 22);
  ctx.fillStyle = 'rgba(255,244,180,0.9)';
  ctx.fillRect(23, -5.4, 2.4, 2.6); ctx.fillRect(23, 2.8, 2.4, 2.6);
}

export function drawCar(ctx, car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Soft shadow under the car.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(1, 3, 26, 14, 0, 0, Math.PI * 2); ctx.fill();
  drawWheels(ctx, car.def, car.steerVis);
  if (car.def.shape === 'falcon') drawFalconBody(ctx, car.def);
  else if (car.def.shape === 'drift') drawDriftBody(ctx, car.def);
  else drawGtBody(ctx, car.def);
  // Player marker: small white chevron above the roof.
  if (car.isPlayer) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(5, -23); ctx.lineTo(0, -20); ctx.lineTo(-5, -23);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
