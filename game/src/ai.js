// ai.js — the rival drivers: a racing line, a braking point, a personality.
//
// Each AI car aims at a point on the centreline ahead of it, steers toward
// it, and picks a target speed from how sharp the road ahead is — braking
// early for the hairpin, flat out on the straight. The three rivals differ
// in skill and in how wide they run, so the field stays close for a whole
// race instead of spreading out, and a little rubber-banding keeps a slow
// player in the fight without ever gifting the win.

import { cornerSharpness, sampleHeading, samplePoint } from './track.js';

/**
 * Make an AI driver for a car.
 * skill 0..1 sets its cornering bravery and top-speed use; lane is its
 * preferred sideways offset on the road, so the three rivals fan out.
 */
export function makeDriver(skill, lane) {
  return {
    skill,
    lane,
    wanderPhase: Math.random() * Math.PI * 2,
    targetSpeed: 0,
  };
}

/** Small helper: wrap an angle to (-PI, PI]. */
function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * Drive one AI car for a frame. `car` is the car, `driver` its brain,
 * `raceProgress` the car's total lap progress (for rubber-banding) and
 * `playerProgress` the player's, `time` the race clock in seconds.
 * Returns the same { steer, throttle, brake, handbrake } shape stepCar takes.
 */
export function driveAI(car, driver, raceProgress, playerProgress, time) {
  // Look further ahead the faster we go; the target point sits on the line.
  const lookahead = 14 + Math.floor(car.speed / 22);
  const target = samplePoint(car.sample + lookahead);
  const targetHeading = sampleHeading(car.sample + lookahead);
  const wander = Math.sin(time * 0.7 + driver.wanderPhase) * 12;
  const lateral = driver.lane + wander;
  const nx = Math.cos(targetHeading + Math.PI / 2);
  const ny = Math.sin(targetHeading + Math.PI / 2);
  const aimX = target.x + nx * lateral;
  const aimY = target.y + ny * lateral;

  const desired = Math.atan2(aimY - car.y, aimX - car.x);
  const headingError = wrapAngle(desired - car.angle);
  const steer = Math.max(-1, Math.min(1, headingError * 2.4));

  // Target speed: slow for the corner ahead, fast on the straight, braver
  // with skill. The hairpin (sharpness near 1) wants ~150 px/s; a gentle
  // sweeper (0.25) still allows ~330.
  const sharp = cornerSharpness(car.sample + 8, 30);
  const cornerSpeed = 430 - 300 * Math.min(1, sharp * 1.6);
  let targetSpeed = Math.min(car.def.topSpeed * (0.86 + driver.skill * 0.12), cornerSpeed);
  // Rubber-band: a rival far behind the player hurries a little, one far
  // ahead eases off — the field stays close without scripting the result.
  const gap = playerProgress - raceProgress;
  if (gap > 0.25) targetSpeed *= 1.06;
  else if (gap < -0.25) targetSpeed *= 0.94;

  driver.targetSpeed = targetSpeed;
  const forwardSpeed = car.velX * Math.cos(car.angle) + car.velY * Math.sin(car.angle);
  let throttle = 0;
  let brake = 0;
  if (forwardSpeed < targetSpeed - 12) throttle = 1;
  else if (forwardSpeed > targetSpeed + 18) brake = 0.85;
  else throttle = 0.35;

  return { steer, throttle, brake, handbrake: false };
}

/** Keep two cars from occupying the same paint: a gentle push-apart. */
export function separateCars(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 44;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        // Scrub a little speed off both, as a real bump would.
        a.velX *= 0.985;
        a.velY *= 0.985;
        b.velX *= 0.985;
        b.velY *= 0.985;
      }
    }
  }
}
