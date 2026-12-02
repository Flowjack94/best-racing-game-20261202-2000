// race.js — the race itself: grid, countdown, laps, standings, results.
//
// A lap counts only after the car passes three gates (25%, 50%, 75% of
// the loop) and then crosses the start/finish line going forward — so
// cutting across the infield or reversing over the line can never fake a
// lap. Positions come from total progress (laps done + distance this lap),
// which is also what the rubber-banding AI reads.

import { createCar, placeCarOnTrack, CAR_DEFS } from './car.js';
import { createAIDriver, AI_NAMES } from './ai.js';

export const RACE_LAPS = 3;
export const COUNTDOWN_SECONDS = 3;

// Gate fractions of the loop a car must pass, in order, before the line counts.
const GATE_FRACTIONS = [0.25, 0.5, 0.75];

export function createRace(track, playerCarDefIndex) {
  const cars = [];
  const playerDef = CAR_DEFS[playerCarDefIndex];
  const defs = [
    playerDef,
    CAR_DEFS[1], CAR_DEFS[2], CAR_DEFS[0], CAR_DEFS[2], CAR_DEFS[1],
  ];
  for (let i = 0; i < 6; i++) {
    const car = createCar(defs[i], i, i === 0);
    const row = Math.floor(i / 2);          // grid rows behind the line
    const col = i % 2;                       // left / right slot
    const back = 40 + row * 62;
    placeCarOnTrack(car, track, track.length - back, col === 0 ? -26 : 26);
    car.progress = -back;
    car.sampleIndex = 0;
    cars.push(car);
  }
  const drivers = cars.map((c, i) => (i === 0 ? null : createAIDriver(0.94 + (i % 5) * 0.02, 0.55 + (i % 4) * 0.12)));
  // Shuffle the AI skill order a little per race so the field feels new.
  drivers[3].skill = 1.0; drivers[4].skill = 0.97;

  return {
    track,
    cars,
    drivers,
    player: cars[0],
    laps: RACE_LAPS,
    state: 'title',        // title | countdown | racing | paused | finished
    countdownT: 0,
    countdownStep: -1,
    raceTime: 0,
    finishedCars: 0,
    results: null,         // [{car, totalTime, bestLap}] in finish order
    message: '',
    messageT: 0,
    playerCarDefIndex,
    aiNames: AI_NAMES,
  };
}

export function startCountdown(race) {
  race.state = 'countdown';
  race.countdownT = 0;
  race.countdownStep = -1;
  race.raceTime = 0;
  race.finishedCars = 0;
  race.results = null;
  for (const car of race.cars) {
    car.lap = 1; car.checkpoints = 0; car.finished = false;
    car.finishTime = 0; car.lapTimes = []; car.bestLap = 0; car.lastLapTime = 0;
    car.lapStart = 0; car.progress = car.progress; // grid offsets kept
  }
  race.player.lapStart = 0;
}

// Called every physics frame while racing. Returns events for main.js:
// {lap: n} when the player completes a lap, {finished: true} at the end.
export function updateRaceTiming(race, dt, onPlayerLap, onPlayerFinish) {
  race.raceTime += dt;
  const step = race.track.length / race.track.sampleCount;
  const N = race.track.sampleCount;

  for (const car of race.cars) {
    if (car.finished) continue;
    // Gates: sample index crossing each quarter of the loop.
    for (let g = 0; g < 3; g++) {
      const gateIdx = Math.floor(GATE_FRACTIONS[g] * N);
      const prev = car._prevIndex ?? car.sampleIndex;
      const crossed = prev < gateIdx && car.sampleIndex >= gateIdx;
      if (crossed && car.checkpoints === g) car.checkpoints = g + 1;
    }
    // Start/finish crossing: index wraps from the last samples to the first.
    const prev = car._prevIndex ?? car.sampleIndex;
    const wrapped = prev > N - 60 && car.sampleIndex < 60;
    if (wrapped && car.checkpoints === 3) {
      car.checkpoints = 0;
      const lapTime = race.raceTime - car.lapStart;
      car.lapStart = race.raceTime;
      car.lapTimes.push(lapTime);
      car.lastLapTime = lapTime;
      if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lap += 1;
      if (car.isPlayer) onPlayerLap(car.lap, lapTime);
      if (car.lap > race.laps) {
        car.finished = true;
        car.finishTime = race.raceTime;
        race.finishedCars += 1;
        if (car.isPlayer) onPlayerFinish();
      }
    }
    car._prevIndex = car.sampleIndex;
    // Grid cars sit behind the line: while still on lap 1 with no gate
    // passed and the sample index in the final stretch, their distance is
    // negative (behind the line), not "almost a full lap done".
    let effDist = car.lapDist;
    if (car.lap === 1 && car.checkpoints === 0 && car.sampleIndex > N - 120) {
      effDist = car.lapDist - race.track.length;
    }
    car.progress = (car.lap - 1) * race.track.length + effDist;
    if (car.finished) car.progress += race.track.length * 10; // finished cars rank first
  }
}

// Current running order, best first.
export function standings(race) {
  return [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

export function playerPosition(race) {
  return standings(race).indexOf(race.player) + 1;
}

export function formatTime(t) {
  if (!t || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

// Freeze the final table once the player finishes (AI cars that have not
// finished yet get projected times from their progress).
export function buildResults(race) {
  const order = standings(race);
  const results = order.map((car) => ({
    car,
    name: car.isPlayer ? 'YOU' : race.aiNames[car.index - 1] || `RIVAL ${car.index}`,
    totalTime: car.finished ? car.finishTime : race.raceTime + (1 - car.progress / (race.laps * race.track.length)) * 95,
    bestLap: car.bestLap,
    laps: Math.min(car.lap, race.laps),
    finished: car.finished,
  }));
  results.sort((a, b) => a.totalTime - b.totalTime);
  return results;
}

export function resetRace(race, playerCarDefIndex) {
  const fresh = createRace(race.track, playerCarDefIndex);
  Object.assign(race, fresh);
}
