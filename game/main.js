// main.js — EMBERLINE GP bootstrap: loop, screens, scenes.
//
// Screens: title → countdown → racing ⇄ paused → results.
// The race is 3 laps, 6 cars, on the Emberline Canyon circuit.
//
// URL hooks (used by the maker's screenshots + self-test, harmless in play):
//   ?scene=title|race|drift|finish   preset the race state for a shot
//   ?autoplay=1                      an AI driver drives the player's car
//   ?selftest=1                      autoplay a full race and report the
//                                    result into #selftest / document.title

import { buildTrack, curvatureAhead } from './track.js';
import { CAR_DEFS, placeCarOnTrack, updateCar } from './car.js';
import { createAIDriver, aiInput } from './ai.js';
import { createAudio } from './audio.js';
import { createInput, hitButton } from './input.js';
import {
  RACE_LAPS, createRace, startCountdown, updateRaceTiming,
  standings, playerPosition, buildResults, resetRace,
} from './race.js';
import { createRenderer, makeFx, render } from './render.js';

const canvas = document.getElementById('game');
const params = new URLSearchParams(location.search);
const scene = params.get('scene') || 'title';
const autoplay = params.get('autoplay') === '1' || params.get('selftest') === '1';
const selftest = params.get('selftest') === '1';

const track = buildTrack();
const renderer = createRenderer(canvas, track);
const input = createInput(canvas);
const audio = createAudio();
const fx = makeFx(renderer);

let selectedCar = 0;
let race = createRace(track, selectedCar);
let screen = 'title';
let playerDriver = createAIDriver(0.99, 0.72);
let finishDelay = 0;
let lastTime = performance.now();

// Debug / playtest handle (read-only state for the maker's checks).
window.__emberline = {
  get screen() { return screen; },
  get race() { return race; },
  get player() { return race.player; },
  get standings() { return standings(race).map((c) => c.index); },
};

// --- scene presets ---------------------------------------------------------

function placeAtProgress(car, lap, frac, lateral, speed) {
  const lapDist = frac * track.length;
  placeCarOnTrack(car, track, lapDist, lateral || 0);
  car.lap = lap;
  car.checkpoints = lap === 3 && frac > 0.9 ? 3 : 0;
  car.lapStart = race.raceTime;
  car._prevIndex = car.sampleIndex;
  car.progress = (lap - 1) * track.length + lapDist;
  if (speed) {
    car.vx = Math.cos(car.angle) * speed;
    car.vy = Math.sin(car.angle) * speed;
    car.speed = speed;
  }
}

function applyScene() {
  if (scene === 'title') return;
  // Every shot starts racing immediately, no countdown.
  race.state = 'racing';
  screen = 'racing';
  race.raceTime = 0;
  if (scene === 'race') {
    // Mid-race, lap 2, on the longest straight at full speed, rivals close.
    // Find the straightest stretch: least total turn over the next 500 px.
    let straight = 0, least = Infinity;
    for (let i = 0; i < track.sampleCount; i++) {
      let turn = 0;
      for (let k = 0; k < 5; k++) turn += Math.abs(track.points[(i + k * 14) % track.sampleCount].curv);
      if (turn < least) { least = turn; straight = i; }
    }
    const frac = straight / track.sampleCount;
    race.raceTime = 27;
    placeAtProgress(race.player, 2, frac, -14, 630);
    race.player.lapStart = 25.6; // lap 2 just started; lap 1 took 25.6 s
    race.player.lapTimes = [25.633];
    race.player.bestLap = 25.633;
    race.player.lastLapTime = 25.633;
    const rivals = [
      [2, frac + 0.012, 18], [2, frac - 0.010, -30], [2, frac + 0.004, 30],
      [2, frac - 0.022, -10], [2, frac + 0.02, 12],
    ];
    race.cars.slice(1).forEach((car, i) => {
      const [lap, f, lat] = rivals[i];
      placeAtProgress(car, lap, ((f % 1) + 1) % 1, lat, 600 + i * 8);
      car.lapTimes = [25.9 + i * 0.6];
      car.bestLap = 25.9 + i * 0.6;
    });
  } else if (scene === 'drift') {
    // Medium corner (not the hairpin): sharp enough to slide, gentle
    // enough to hold the slide on the asphalt instead of the sand.
    let corner = 0, best = Infinity;
    for (let i = 0; i < track.sampleCount; i++) {
      const c = Math.abs(track.points[i].curv);
      const d = Math.abs(c - 0.35);
      if (d < best) { best = d; corner = i; }
    }
    const lapDist = (corner / track.sampleCount) * track.length;
    placeCarOnTrack(race.player, track, lapDist - 130, 10);
    race.player.lap = 2;
    race.raceTime = 30;
    race.player.lapStart = 25.6;
    race.player.lapTimes = [25.633];
    race.player.bestLap = 25.633;
    const sp = 520;
    race.player.vx = Math.cos(race.player.angle) * sp;
    race.player.vy = Math.sin(race.player.angle) * sp;
    race.player.speed = sp;
    race.player.lateralSlip = 260;
    // Pre-seed skid marks + smoke behind the car so the drift reads at once.
    for (let k = 1; k <= 26; k++) {
      const bx = race.player.x - Math.cos(race.player.angle) * k * 14;
      const by = race.player.y - Math.sin(race.player.angle) * k * 14;
      fx.skid(bx, by, bx + 8, by + 3);
      if (k % 2 === 0) fx.smoke(bx, by);
    }
    race.cars.slice(1).forEach((car, i) => {
      // Rivals right around the same corner, so the shot has a field.
      const off = [-260, 240, -520, 480, 760][i];
      const f = (((lapDist + off) / track.length) % 1 + 1) % 1;
      placeAtProgress(car, 2, f, (i % 2 ? 24 : -24), 470 + i * 10);
    });
  } else if (scene === 'finish' || scene === 'results') {
    // Final lap, metres from the line, rivals close behind.
    race.raceTime = 75;
    placeAtProgress(race.player, 3, 0.965, -12, 560);
    race.player.lapStart = 50.5;
    race.player.checkpoints = 3;
    race.cars.slice(1).forEach((car, i) => {
      placeAtProgress(car, 3, 0.93 - i * 0.012, (i % 2 ? 22 : -22), 540);
      car.lapStart = 51;
      car.checkpoints = 3;
    });
    if (scene === 'results') {
      // ...and the race already over: results table with the player P1.
      race.raceTime = 76.5;
      race.player.finished = true;
      race.player.finishTime = 75.4;
      race.player.lap = 4;
      race.player.lapTimes = [25.633, 24.883, 24.917];
      race.player.bestLap = 24.883;
      race.player.lastLapTime = 24.917;
      race.cars.slice(1).forEach((car, i) => {
        car.bestLap = 25.0 + i * 0.5;
        car.lastLapTime = car.bestLap;
      });
      race.results = buildResults(race);
      race.state = 'finished';
      screen = 'results';
    }
  }
  for (const car of race.cars) car._prevIndex = car.sampleIndex;
}

// --- race flow -------------------------------------------------------------

function beginRace() {
  audio.ensure();
  audio.click();
  resetRace(race, selectedCar);
  race = race; // resetRace mutates in place; keep the same object
  startCountdown(race);
  screen = 'countdown';
  finishDelay = 0;
}

function backToTitle() {
  audio.click();
  resetRace(race, selectedCar);
  race.state = 'title';
  screen = 'title';
}

function onPlayerLap(lap, lapTime) {
  if (lap > RACE_LAPS) return;
  audio.lapBeep();
  race.message = lap === RACE_LAPS ? 'FINAL LAP!' : `LAP ${lap}`;
  race.messageT = 1.6;
}

function onPlayerFinish() {
  audio.fanfare();
  race.message = 'FINISH!';
  race.messageT = 1.6;
  finishDelay = 1.6;
}

// --- per-frame updates -----------------------------------------------------

function update(dt) {
  if (race.messageT > 0) race.messageT -= dt;

  if (screen === 'title') {
    // Arrow keys / click pick the car; Enter / click starts.
    if (input.wasPressed('ArrowLeft') || input.wasPressed('KeyA')) {
      selectedCar = (selectedCar + CAR_DEFS.length - 1) % CAR_DEFS.length;
      race = createRace(track, selectedCar);
      audio.ensure(); audio.click();
    }
    if (input.wasPressed('ArrowRight') || input.wasPressed('KeyD')) {
      selectedCar = (selectedCar + 1) % CAR_DEFS.length;
      race = createRace(track, selectedCar);
      audio.ensure(); audio.click();
    }
    if (input.wasPressed('Enter')) beginRace();
    for (const c of input.consumeClicks()) {
      audio.ensure();
      const b = hitButton(renderer.buttons, c.x, c.y);
      if (!b) continue;
      if (b.id === 'start') beginRace();
      else if (b.id.startsWith('car-')) {
        selectedCar = Number(b.id.slice(4));
        race = createRace(track, selectedCar);
        audio.click();
      }
    }
    return;
  }

  if (screen === 'paused') {
    if (input.wasPressed('KeyP') || input.wasPressed('Escape')) {
      screen = 'racing'; race.state = 'racing'; audio.click();
    }
    if (input.wasPressed('KeyR')) beginRace();
    for (const c of input.consumeClicks()) {
      const b = hitButton(renderer.buttons, c.x, c.y);
      if (!b) continue;
      if (b.id === 'resume') { screen = 'racing'; race.state = 'racing'; }
      else if (b.id === 'restart') beginRace();
      else if (b.id === 'quit') backToTitle();
    }
    return;
  }

  if (screen === 'results') {
    if (input.wasPressed('KeyR') || input.wasPressed('Enter')) beginRace();
    for (const c of input.consumeClicks()) {
      const b = hitButton(renderer.buttons, c.x, c.y);
      if (!b) continue;
      if (b.id === 'again') beginRace();
      else if (b.id === 'quit') backToTitle();
    }
    return;
  }

  if (screen === 'countdown') {
    race.countdownT += dt;
    const step = Math.floor(race.countdownT);
    if (step !== race.countdownStep) {
      race.countdownStep = step;
      if (step < 3) audio.countBeep();
      else {
        audio.goBeep();
        race.state = 'racing';
        screen = 'racing';
      }
    }
    if (input.wasPressed('KeyM')) audio.toggleMute();
    return;
  }

  // racing
  if (input.wasPressed('KeyP') || input.wasPressed('Escape')) {
    screen = 'paused'; race.state = 'paused'; audio.idle(); return;
  }
  if (input.wasPressed('KeyR')) { beginRace(); return; }
  if (input.wasPressed('KeyM')) audio.toggleMute();

  const playerInput = autoplay
    ? aiInput(playerDriver, race.player, track, race.player.progress, dt)
    : input.drive();
  // Drift shot: hold the handbrake through the corner and steer hard
  // into it, so the tail steps out and the slide, smoke and skid marks
  // are fresh in the frame. No braking: full speed into the corner.
  if (scene === 'drift' && race.raceTime < 36.5) {
    const turn = curvatureAhead(track, race.player.sampleIndex, 200);
    playerInput.handbrake = true;
    playerInput.throttle = 1;
    playerInput.brake = 0;
    playerInput.steer = turn >= 0 ? 0.75 : -0.75;
  }
  updateCar(race.player, playerInput, dt, track, fx);
  for (let i = 1; i < race.cars.length; i++) {
    const car = race.cars[i];
    const d = race.drivers[i];
    updateCar(car, aiInput(d, car, track, race.player.progress, dt), dt, track, fx);
  }
  updateRaceTiming(race, dt, onPlayerLap, onPlayerFinish);
  audio.setEngine(
    Math.min(1, Math.abs(race.player.speed) / 640),
    race.player.drifting,
    race.player.offTrack,
  );
  if (race.player.scraping) audio.scrape();

  if (finishDelay > 0) {
    finishDelay -= dt;
    if (finishDelay <= 0) {
      race.results = buildResults(race);
      race.state = 'finished';
      screen = 'results';
      audio.idle();
      if (selftest) reportSelftest(true);
    }
  }
  if (selftest && race.raceTime > 300 && !race.player.finished) reportSelftest(false);
}

function reportSelftest(passed) {
  const el = document.getElementById('selftest');
  const pos = playerPosition(race);
  const data = {
    pass: passed,
    screen,
    position: pos,
    raceTime: Math.round(race.raceTime * 100) / 100,
    laps: race.player.lap,
    lapTimes: race.player.lapTimes.map((t) => Math.round(t * 100) / 100),
    bestLap: Math.round(race.player.bestLap * 100) / 100,
    results: race.results ? race.results.map((r) => r.name) : null,
  };
  el.textContent = JSON.stringify(data);
  el.hidden = false;
  document.title = passed ? `SELFTEST PASS pos=${pos}` : 'SELFTEST FAIL timeout';
}

// --- main loop -------------------------------------------------------------

let frameCount = 0;
function frame(now) {
  const dt = Math.min(1 / 30, Math.max(0.0001, (now - lastTime) / 1000));
  lastTime = now;
  update(dt);
  frameCount++;
  // Self-test runs the full race: skip most rendering so the simulation
  // finishes in reasonable time (logic, not pixels, is under test).
  if (!selftest || frameCount % 10 === 0) {
    render(renderer, {
      race, screen, selectedCar, pos: playerPosition(race), dt, CAR_DEFS,
    });
  }
  input.endFrame();
  if (params.get('debug') === '1') {
    const el = document.getElementById('selftest');
    const p = race.player;
    el.textContent = JSON.stringify({
      screen,
      t: Math.round(race.raceTime * 100) / 100,
      speed: Math.round(p.speed), lat: Math.round(p.lateralSlip),
      drifting: p.drifting, offTrack: p.offTrack, scraping: p.scraping,
      lap: p.lap, sample: p.sampleIndex, skidMarks: renderer.skidMarks.length,
      particles: renderer.particles.length,
    });
    el.hidden = false;
  }
  requestAnimationFrame(frame);
}

renderer.ready.then(() => {
  if (scene !== 'title') applyScene();
  if (selftest && scene === 'title') {
    // Self-test runs a full race from the grid.
    beginRace();
  }
  requestAnimationFrame(frame);
});
