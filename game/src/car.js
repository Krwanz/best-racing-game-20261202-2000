// car.js — one race car: arcade physics with a drift you can feel.
//
// The car keeps a velocity vector, not just a speed: steering rotates the
// heading, the engine pushes along it, and grip bleeds the sideways part of
// the velocity away. Steer hard at speed (or tap the handbrake) and grip
// drops, the tail steps out, and the rear wheels leave tyre marks — that is
// the drift. Off the asphalt the engine is strangled and the car drags.

import { TRACK_HALF_WIDTH, cornerSharpness, nearestSample, sampleHeading, samplePoint } from './track.js';

/** The four cars of the Senja Circuit, each with its own silhouette and feel. */
export const CAR_DEFS = [
  {
    id: 'kancil',
    name: 'Kancil',
    color: '#ff7a1a',
    dark: '#c2570a',
    accent: '#ffd23f',
    topSpeed: 430,
    accel: 300,
    grip: 5.2,
    steer: 2.5,
    blurb: 'Balanced — quick everywhere.',
  },
  {
    id: 'garuda',
    name: 'Garuda',
    color: '#e63946',
    dark: '#a11f2b',
    accent: '#f1fa8c',
    topSpeed: 472,
    accel: 285,
    grip: 4.6,
    steer: 2.35,
    blurb: 'Fastest on the straight.',
  },
  {
    id: 'komodo',
    name: 'Komodo',
    color: '#2a9d8f',
    dark: '#1c6b62',
    accent: '#e9f5ec',
    topSpeed: 408,
    accel: 315,
    grip: 6.4,
    steer: 2.7,
    blurb: 'Grips hardest, brakes latest.',
  },
  {
    id: 'cendrawasih',
    name: 'Cendrawasih',
    color: '#7b5ea7',
    dark: '#563d7d',
    accent: '#ffd6ff',
    topSpeed: 440,
    accel: 295,
    grip: 5.0,
    steer: 2.55,
    blurb: 'A violet all-rounder.',
  },
];

/** Pixels per second shown as one km/h on the speed readout. */
export const KMH_PER_PXS = 0.45;

/** Make a car from a definition; call placeOnTrack to put it on the road. */
export function makeCar(def) {
  return {
    def,
    x: 0,
    y: 0,
    angle: 0,
    velX: 0,
    velY: 0,
    speed: 0,
    sample: 0,
    lateral: 0,
    offTrack: false,
    drifting: false,
    steerVisual: 0,
    throttle: 0,
    brake: 0,
    finished: false,
    finishTime: null,
    lapStartTime: 0,
    lapTimes: [],
    bestLap: null,
  };
}

/** Put a car on the track at a sample, offset sideways by `lateral` pixels. */
export function placeOnTrack(car, sample, lateral = 0) {
  const heading = sampleHeading(sample);
  const p = samplePoint(sample);
  const nx = Math.cos(heading + Math.PI / 2);
  const ny = Math.sin(heading + Math.PI / 2);
  car.x = p.x + nx * lateral;
  car.y = p.y + ny * lateral;
  car.angle = heading;
  car.velX = 0;
  car.velY = 0;
  car.speed = 0;
  car.sample = sample;
  car.lateral = lateral;
}

/**
 * Step one car by `dt` seconds. `drive` is { steer (-1..1), throttle (0..1),
 * brake (0..1), handbrake (bool) }. Returns what the race loop turns into
 * tyre marks, dust and sound: { drift, offTrack, slip }.
 */
export function stepCar(car, drive, dt) {
  const def = car.def;
  const forwardX = Math.cos(car.angle);
  const forwardY = Math.sin(car.angle);
  // Speed along the car's nose, and the sideways slide across it.
  let forwardSpeed = car.velX * forwardX + car.velY * forwardY;
  let lateralSpeed = -car.velX * forwardY + car.velY * forwardX;

  const near = nearestSample(car.x, car.y, car.sample);
  car.sample = near.index;
  car.offTrack = near.distance > TRACK_HALF_WIDTH;

  // Steering bites less the faster you go; a stopped car cannot turn.
  const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 140);
  const steerRate = def.steer * (1.25 - 0.65 * Math.min(1, Math.abs(forwardSpeed) / def.topSpeed)) * speedFactor;
  car.angle += drive.steer * steerRate * dt * (forwardSpeed >= 0 ? 1 : -1);
  car.steerVisual += (drive.steer - car.steerVisual) * Math.min(1, dt * 10);

  // Engine: full power on the road, strangled on the grass.
  const power = car.offTrack ? 0.45 : 1;
  const topSpeed = car.offTrack ? def.topSpeed * 0.55 : def.topSpeed;
  if (drive.throttle > 0 && forwardSpeed < topSpeed) {
    forwardSpeed += def.accel * power * drive.throttle * dt;
  }
  if (drive.brake > 0) {
    const decel = 520 * drive.brake;
    forwardSpeed -= Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed), decel * dt);
    // Reversing out of a spin, slowly, when already stopped.
    if (Math.abs(forwardSpeed) < 4 && drive.brake > 0) forwardSpeed -= 60 * dt;
  }
  // Rolling drag and air drag grow with speed.
  forwardSpeed -= forwardSpeed * (car.offTrack ? 0.55 : 0.22) * dt;
  forwardSpeed -= Math.sign(forwardSpeed) * 0.00045 * forwardSpeed * forwardSpeed * dt;
  if (Math.abs(forwardSpeed) < 1.5 && drive.throttle === 0) forwardSpeed = 0;

  // Grip: the sideways slide decays; hard steering or the handbrake loosens it.
  const sliding = Math.abs(drive.steer) > 0.75 && Math.abs(forwardSpeed) > 170;
  const grip = drive.handbrake ? 1.4 : sliding ? def.grip * 0.45 : def.grip;
  lateralSpeed *= Math.max(0, 1 - grip * dt);
  car.drifting = Math.abs(lateralSpeed) > 55 && Math.abs(forwardSpeed) > 120;

  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  car.velX = nx * forwardSpeed + -ny * lateralSpeed;
  car.velY = ny * forwardSpeed + nx * lateralSpeed;
  car.x += car.velX * dt;
  car.y += car.velY * dt;
  car.speed = Math.hypot(car.velX, car.velY);
  car.throttle = drive.throttle;
  car.brake = drive.brake;

  return {
    drift: car.drifting,
    offTrack: car.offTrack,
    slip: Math.abs(lateralSpeed),
  };
}

/** Speed shown on the HUD, in km/h. */
export function speedKmh(car) {
  return Math.round(car.speed * KMH_PER_PXS);
}

/** How sharp the corner ahead of this car is — shared with the AI. */
export function cornerAhead(car, lookahead = 26) {
  return cornerSharpness(car.sample, lookahead);
}
