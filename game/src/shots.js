// shots.js — staged scenes for the entry's screenshots.
//
// `?shot=start|corner|finish` drops the race into a chosen moment with the
// cars, the lap and the speed already set, so a screenshot shows the game at
// its best: the start line, a mid-race corner, the finish. Nothing here is
// a fake render — the scene is the real game state, drawn by the real
// renderer, with the HUD on. The race then carries on from that moment if
// the player drives.

import { placeOnTrack, stepCar } from './car.js';
import { driveAI } from './ai.js';
import { STATE_RACING } from './race.js';
import { sampleHeading, samplePoint } from './track.js';
/**
 * Stage a screenshot scene on `race`. Returns true when `name` is known.
 * The camera, the HUD and the physics all read the same state afterwards,
 * so the shot is the game, not a picture of it.
 */
export function stageShot(race, name) {
  if (name === 'start') return stageStart(race);
  if (name === 'corner') return stageCorner(race);
  if (name === 'finish') return stageFinish(race);
  return false;
}

/** Put every car on the grid and set them rolling, just past the green light. */
function setRolling(race, time) {
  race.state = STATE_RACING;
  race.time = time;
  race.countdownStep = 2;
  race.cars.forEach((car) => {
    car.lapStartTime = 0;
  });
  race.lapStart = 0;
}

/** Give a car a rolling start at `speed` along its heading. */
function rollingSpeed(car, speed) {
  car.velX = Math.cos(car.angle) * speed;
  car.velY = Math.sin(car.angle) * speed;
  car.speed = speed;
}

/** A point on the road at a sample, offset sideways by `lateral` pixels. */
function roadPoint(sample, lateral) {
  const p = samplePoint(sample);
  const h = sampleHeading(sample);
  return {
    x: p.x + Math.cos(h + Math.PI / 2) * lateral,
    y: p.y + Math.sin(h + Math.PI / 2) * lateral,
  };
}

/** The cover: the grid launching off the chequered line, lap 1, speed rising. */
function stageStart(race) {
  race.progress = race.cars.map(() => 0.01);
  race.lastSample = race.cars.map((c) => c.sample);
  setRolling(race, 1.4);
  // Launch every car forward a little, so the shot has motion in it.
  race.cars.forEach((car, i) => {
    const drive = i === 0
      ? { steer: 0, throttle: 1, brake: 0, handbrake: false }
      : driveAI(car, race.drivers[i], race.progress[i], race.progress[0], race.time);
    for (let k = 0; k < 40; k++) stepCar(car, drive, 1 / 60);
    race.lastSample[i] = car.sample;
  });
  return true;
}

/**
 * Mid-race: lap 2, the player arriving at the hairpin with tyre marks
 * already on the road and two rivals in frame, one ahead and one behind.
 * The hairpin sits near sample 270 of the 660-sample loop. The cars are
 * staged with rolling speed and the autopilot drives from there, so the
 * shot catches them on the road, mid-corner — the screenshot script waits
 * until the player is inside the hairpin before it shoots.
 */
function stageCorner(race) {
  const hairpin = 250;
  placeOnTrack(race.cars[0], hairpin, -14);
  placeOnTrack(race.cars[1], hairpin + 26, 18);
  placeOnTrack(race.cars[2], hairpin - 30, -30);
  placeOnTrack(race.cars[3], hairpin - 70, 24);
  race.progress = [1.38, 1.42, 1.33, 1.27];
  race.lastSample = race.cars.map((c) => c.sample);
  race.lap = 2;
  setRolling(race, 52.4);
  race.cars[0].lapTimes = [26.1];
  race.cars[0].bestLap = 26.1;
  race.cars[0].lapStartTime = 26.1;
  race.cars.forEach((car) => rollingSpeed(car, 250));
  // Seed tyre marks along the hairpin's arc, where the camera will find them.
  for (let s = -10; s <= 45; s += 5) {
    const p = roadPoint(hairpin + s, -14);
    race.tyreMarks.push({ x: p.x, y: p.y, angle: sampleHeading(hairpin + s), life: 0.85 });
  }
  return true;
}

/** The final straight: lap 3, the chequered line ahead, flat out.
 * The player is staged on the approach to the last corner, rolling fast;
 * the autopilot brakes for the corner and powers onto the straight, and
 * the screenshot script waits until the player is on the straight with
 * the line in sight before it shoots. */
function stageFinish(race) {
  const approach = 594;
  placeOnTrack(race.cars[0], approach, -10);
  placeOnTrack(race.cars[1], approach - 18, 22);
  placeOnTrack(race.cars[2], approach - 42, -28);
  placeOnTrack(race.cars[3], approach - 66, 16);
  race.progress = [2.9, 2.87, 2.84, 2.8];
  race.lastSample = race.cars.map((c) => c.sample);
  race.lap = 3;
  setRolling(race, 78.9);
  race.cars[0].lapTimes = [26.1, 25.4];
  race.cars[0].bestLap = 25.4;
  race.cars[0].lapStartTime = 51.5;
  race.cars.forEach((car) => rollingSpeed(car, 340));
  return true;
}
