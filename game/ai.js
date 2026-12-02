// ai.js — the rival drivers.
//
// Each AI reads the road ahead, not a script: it steers toward a lookahead
// point on the centreline, brakes for the corner it is about to reach, and
// lifts early where the track tightens. Five drivers with different skill
// and nerve, plus rubber-banding — a rival that falls behind gets a little
// more top speed, one that pulls away gets a little less — so the field
// stays close for the whole race instead of stringing out by lap two.
// The same driver can also drive the player's car (autoplay / demo).

import { curvatureAhead, sampleAt } from './track.js';

export const AI_NAMES = ['VEX', 'MIRA', 'KOBO', 'SABLE', 'JUNO'];

export function createAIDriver(skill, nerve) {
  return { skill, nerve, steerSmooth: 0 };
}

// targetSpeed: the speed this driver wants right now, px/s.
function targetSpeedFor(driver, car, track, gapToPlayer) {
  const def = car.def;
  // Corner ahead: read the turn 160 px and 340 px out; the sharper it is,
  // the slower the entry. Nerve scales how late the driver brakes.
  const turnNear = Math.abs(curvatureAhead(track, car.sampleIndex, 170));
  const turnFar = Math.abs(curvatureAhead(track, car.sampleIndex, 360));
  const turn = Math.max(turnNear, turnFar * 0.8);
  let cornerSpeed = def.topSpeed;
  if (turn > 0.25) cornerSpeed = def.topSpeed * (0.42 + (1 - driver.nerve) * 0.1);
  else if (turn > 0.12) cornerSpeed = def.topSpeed * 0.72;
  else if (turn > 0.05) cornerSpeed = def.topSpeed * 0.88;
  // Rubber band: up to +20% when behind the player, -10% when ahead,
  // so a rival that falls back reels the field in instead of vanishing.
  const band = 1 + Math.max(-0.10, Math.min(0.20, gapToPlayer / 3000));
  return cornerSpeed * driver.skill * band;
}

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Returns {throttle, brake, steer, handbrake} for this frame.
export function aiInput(driver, car, track, playerProgress, dt) {
  const def = car.def;
  const speed = Math.abs(car.speed);

  // Lookahead grows with speed so the car aims further down the road.
  const look = 95 + speed * 0.32;
  const { point } = sampleAt(track, car.lapDist + look);
  // Aim slightly inside the corner: offset toward the turn.
  const turn = curvatureAhead(track, car.sampleIndex, 200);
  const inside = turn > 0.04 ? 1 : turn < -0.04 ? -1 : 0;
  const nx = Math.cos(point.angle + Math.PI / 2);
  const ny = Math.sin(point.angle + Math.PI / 2);
  const tx = point.x + nx * inside * 16;
  const ty = point.y + ny * inside * 16;

  const want = Math.atan2(ty - car.y, tx - car.x);
  const diff = angleDiff(car.angle, want);
  const steer = Math.max(-1, Math.min(1, diff * 2.4));
  driver.steerSmooth += (steer - driver.steerSmooth) * Math.min(1, dt * 9);

  // Off-track recovery: point back at the centreline.
  const gapToPlayer = playerProgress - car.progress;
  const target = targetSpeedFor(driver, car, track, gapToPlayer);
  const input = { throttle: 0, brake: 0, steer: driver.steerSmooth, handbrake: false };
  if (car.offTrack) {
    // Lift, steer home, never floor it in the sand.
    input.throttle = 0.35;
    if (speed > 240) input.brake = 0.5;
  } else if (speed < target) {
    input.throttle = 1;
  } else if (speed > target + 26) {
    input.brake = 0.85;
  } else {
    input.throttle = 0.55;
  }
  // A nervous driver sometimes flicks the handbrake into a hairpin.
  if (driver.nerve > 0.8 && Math.abs(curvatureAhead(track, car.sampleIndex, 150)) > 0.5 && speed > 420) {
    input.handbrake = true;
  }
  return input;
}
