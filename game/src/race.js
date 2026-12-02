// race.js — the race itself: its states, its laps, its positions.
//
// MENU -> COUNTDOWN (three red lights, then green) -> RACING (three laps
// against three rivals) -> FINISHED (the results table). A car's lap is its
// progress along the centreline, accumulated sample by sample so crossing
// the start line the wrong way never counts; positions are that progress,
// so the field is always honestly ordered.

import { CAR_DEFS, makeCar, placeOnTrack, speedKmh, stepCar } from './car.js';
import { driveAI, makeDriver, separateCars } from './ai.js';
import { LAP_LENGTH, SAMPLE_COUNT } from './track.js';

/** Race states. */
export const STATE_MENU = 'menu';
export const STATE_COUNTDOWN = 'countdown';
export const STATE_RACING = 'racing';
export const STATE_FINISHED = 'finished';

/** Laps in a race. */
export const TOTAL_LAPS = 3;

/** Make a fresh race. `playerDef` is the chosen car definition. */
export function makeRace(playerDef) {
  const defs = [playerDef, ...CAR_DEFS.filter((d) => d.id !== playerDef.id)];
  const cars = defs.map((d) => makeCar(d));
  // Grid: two rows of two, just past the start line on the straight,
  // staggered sideways. (The line sits right after the last corner, so the
  // grid cannot sit behind it on a curve.)
  const grid = [
    { sample: 4, lateral: -26 },
    { sample: 4, lateral: 26 },
    { sample: 12, lateral: -26 },
    { sample: 12, lateral: 26 },
  ];
  cars.forEach((car, i) => placeOnTrack(car, grid[i].sample, grid[i].lateral));
  const drivers = [
    null,
    makeDriver(0.88, -18),
    makeDriver(0.72, 20),
    makeDriver(0.58, 0),
  ];
  return {
    state: STATE_MENU,
    cars,
    drivers,
    playerIndex: 0,
    countdown: 0,
    countdownStep: -1,
    time: 0,
    progress: cars.map(() => 0),
    lastSample: cars.map((c) => c.sample),
    lap: 1,
    lapStart: 0,
    position: 4,
    results: null,
    paused: false,
    autopilot: false,
    tyreMarks: [],
    particles: [],
    message: null,
    messageTime: 0,
  };
}

/** Total lap progress of car `i`: laps completed + fraction of the current lap. */
export function carProgress(race, i) {
  return race.progress[i];
}

/** The player's current lap, 1-based. */
export function playerLap(race) {
  return Math.min(TOTAL_LAPS, Math.floor(race.progress[race.playerIndex]) + 1);
}

/** The player's position, 1-based, by progress. */
export function playerPosition(race) {
  const mine = race.progress[race.playerIndex];
  let pos = 1;
  for (let i = 0; i < race.cars.length; i++) {
    if (i !== race.playerIndex && race.progress[i] > mine) pos++;
  }
  return pos;
}

/** Format seconds as M:SS.mmm for the race clock and lap times. */
export function formatTime(t) {
  if (t === null || t === undefined || !Number.isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

/** Begin the countdown from the menu. */
export function startCountdown(race) {
  race.state = STATE_COUNTDOWN;
  race.countdown = 0;
  race.countdownStep = -1;
  race.time = 0;
  race.progress = race.cars.map(() => 0);
  race.lastSample = race.cars.map((c) => c.sample);
  race.lap = 1;
  race.lapStart = 0;
  race.results = null;
  race.cars.forEach((car) => {
    car.finished = false;
    car.finishTime = null;
    car.lapTimes = [];
    car.bestLap = null;
    car.lapStartTime = 0;
    car.velX = 0;
    car.velY = 0;
    car.speed = 0;
  });
}

/** The race clock starts the moment the lights go green. */
function goGreen(race) {
  race.state = STATE_RACING;
  race.time = 0;
  race.lapStart = 0;
  race.cars.forEach((car) => {
    car.lapStartTime = 0;
  });
}

/** Advance one car's progress from its centreline samples, handling the wrap. */
function advanceProgress(race, i) {
  const car = race.cars[i];
  let delta = car.sample - race.lastSample[i];
  if (delta < -SAMPLE_COUNT / 2) delta += SAMPLE_COUNT;
  else if (delta > SAMPLE_COUNT / 2) delta -= SAMPLE_COUNT;
  race.lastSample[i] = car.sample;
  // Ignore wild jumps (a reset or a teleport): progress only creeps forward.
  if (Math.abs(delta) > SAMPLE_COUNT / 4) return;
  race.progress[i] += delta / SAMPLE_COUNT;
}

/** Record a lap for a car; returns the lap time, or null when it was not a lap. */
function recordLap(race, i) {
  const car = race.cars[i];
  const lapTime = race.time - car.lapStartTime;
  car.lapTimes.push(lapTime);
  if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
  car.lapStartTime = race.time;
  return lapTime;
}

/** Build the results table once the player finishes. */
function buildResults(race) {
  const player = race.cars[race.playerIndex];
  const rows = race.cars.map((car, i) => {
    let total;
    if (car.finished) {
      total = car.finishTime;
    } else {
      // Project the rivals' finish from what is left and how fast they go.
      const remaining = Math.max(0, TOTAL_LAPS - race.progress[i]);
      const speed = Math.max(60, car.speed);
      total = race.time + (remaining * LAP_LENGTH) / speed;
    }
    return { name: car.def.name, color: car.def.color, isPlayer: i === race.playerIndex, total, bestLap: car.bestLap };
  });
  rows.sort((a, b) => a.total - b.total);
  rows.forEach((row, i) => {
    row.place = i + 1;
  });
  race.results = {
    rows,
    playerPlace: rows.find((r) => r.isPlayer).place,
    playerTime: player.finishTime,
    playerBest: player.bestLap,
  };
}

/** Leave a fading tyre mark where a drifting car's rear wheels were. */
function addTyreMark(race, car) {
  const backX = car.x - Math.cos(car.angle) * 14;
  const backY = car.y - Math.sin(car.angle) * 14;
  const sideX = Math.cos(car.angle + Math.PI / 2);
  const sideY = Math.sin(car.angle + Math.PI / 2);
  for (const s of [-8, 8]) {
    race.tyreMarks.push({
      x: backX + sideX * s,
      y: backY + sideY * s,
      angle: car.angle,
      life: 1,
    });
  }
  if (race.tyreMarks.length > 420) race.tyreMarks.splice(0, race.tyreMarks.length - 420);
}

/** Puff dust when a car slides off the road. */
function addDust(race, car) {
  race.particles.push({
    x: car.x + (Math.random() - 0.5) * 30,
    y: car.y + (Math.random() - 0.5) * 30,
    vx: (Math.random() - 0.5) * 40,
    vy: (Math.random() - 0.5) * 40,
    life: 0.7,
    maxLife: 0.7,
    size: 5 + Math.random() * 7,
    color: '#c9a06a',
  });
  if (race.particles.length > 240) race.particles.splice(0, race.particles.length - 240);
}

/**
 * Step the race by `dt` seconds. `input` is the player's drive state
 * ({ steer, throttle, brake, handbrake }) and is ignored outside RACING.
 * Returns events for the sound layer: { beep, go, finish, drift, offTrack }.
 */
export function stepRace(race, input, dt) {
  const events = { beep: 0, go: false, finish: false, drift: false, offTrack: false };
  if (race.paused) return events;

  if (race.state === STATE_COUNTDOWN) {
    race.countdown += dt;
    const step = Math.floor(race.countdown);
    if (step !== race.countdownStep && step < 3) {
      race.countdownStep = step;
      events.beep = 440;
    }
    if (race.countdown >= 3) {
      goGreen(race);
      events.beep = 880;
      events.go = true;
    }
    return events;
  }

  if (race.state !== STATE_RACING) return events;

  race.time += dt;
  const player = race.cars[race.playerIndex];

  // The player drives, unless autopilot (attract mode) is on.
  const playerDrive = race.autopilot
    ? driveAI(player, { skill: 0.8, lane: 0, wanderPhase: 1.3, targetSpeed: 0 }, race.progress[race.playerIndex], race.progress[race.playerIndex], race.time)
    : input;
  const playerEvents = stepCar(player, playerDrive, dt);
  if (playerEvents.drift) {
    addTyreMark(race, player);
    events.drift = true;
  }
  if (playerEvents.offTrack && player.speed > 60) {
    addDust(race, player);
    events.offTrack = true;
  }

  for (let i = 0; i < race.cars.length; i++) {
    if (i === race.playerIndex) continue;
    const car = race.cars[i];
    const drive = driveAI(car, race.drivers[i], race.progress[i], race.progress[race.playerIndex], race.time);
    const ev = stepCar(car, drive, dt);
    if (ev.drift) addTyreMark(race, car);
    if (ev.offTrack && car.speed > 60) addDust(race, car);
  }
  separateCars(race.cars);

  // Laps and finishes.
  for (let i = 0; i < race.cars.length; i++) {
    const before = Math.floor(race.progress[i]);
    advanceProgress(race, i);
    const after = Math.floor(race.progress[i]);
    if (after > before && after <= TOTAL_LAPS) {
      const lapTime = recordLap(race, i);
      if (i === race.playerIndex) {
        race.lap = Math.min(TOTAL_LAPS, after + 1);
        race.message = after >= TOTAL_LAPS ? null : `LAP ${after + 1} — ${formatTime(lapTime)}`;
        race.messageTime = 2.2;
      }
    }
    if (!race.cars[i].finished && race.progress[i] >= TOTAL_LAPS) {
      race.cars[i].finished = true;
      race.cars[i].finishTime = race.time;
    }
  }

  if (race.messageTime > 0) race.messageTime -= dt;

  // Fade tyre marks and dust.
  for (const mark of race.tyreMarks) mark.life -= dt * 0.12;
  race.tyreMarks = race.tyreMarks.filter((m) => m.life > 0);
  for (const p of race.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  race.particles = race.particles.filter((p) => p.life > 0);

  if (player.finished) {
    buildResults(race);
    race.state = STATE_FINISHED;
    events.finish = true;
  }
  return events;
}

/** Speed readout for the HUD, in km/h. */
export function playerSpeedKmh(race) {
  return speedKmh(race.cars[race.playerIndex]);
}
