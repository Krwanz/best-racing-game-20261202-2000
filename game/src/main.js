// main.js — the bootstrap: the loop, the menu wiring, the debug handle.
//
// One animation frame per tick: read the keys, step the race, play its
// sounds, draw it. The menu's buttons live in the renderer; a click here
// is matched against the rectangles the renderer drew this frame. The
// `?shot=` scenes and the `?demo=1` autopilot are real game states, not
// shortcuts around the game — the play-test drives through them.

import { CAR_DEFS } from './car.js';
import { STATE_COUNTDOWN, STATE_FINISHED, STATE_MENU, STATE_RACING, makeRace, playerPosition, playerSpeedKmh, startCountdown, stepRace } from './race.js';
import { makeRenderer, VIEW_W, VIEW_H } from './render.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(window.location.search);
const input = makeInput(canvas);
const renderer = makeRenderer(canvas);
const audio = makeAudio();

const ui = {
  selectedCar: 0,
  mouseX: 0,
  mouseY: 0,
};

let race = makeRace(CAR_DEFS[ui.selectedCar]);
let lastTime = performance.now();
let statusText = '';

/** Rebuild the race around a newly picked car, back on the menu. */
function pickCar(index) {
  if (index === ui.selectedCar && race.state === STATE_MENU) return;
  ui.selectedCar = index;
  race = makeRace(CAR_DEFS[ui.selectedCar]);
}

/** Announce the state for screen readers, sparingly. */
function announce(text) {
  if (text === statusText) return;
  statusText = text;
  statusEl.textContent = text;
}

/** What a click on a menu button does. */
function handleButton(id) {
  if (id === 'start') {
    audio.unlock();
    startCountdown(race);
    announce('Race started. Three, two, one, go.');
  } else if (id === 'again') {
    race = makeRace(CAR_DEFS[ui.selectedCar]);
    startCountdown(race);
  } else if (id === 'menu') {
    race = makeRace(CAR_DEFS[ui.selectedCar]);
  } else if (id.startsWith('car-')) {
    pickCar(Number(id.slice(4)));
  }
}

/** One frame: input, race, sound, picture. */
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  input.poll();
  ui.mouseX = input.mouseX;
  ui.mouseY = input.mouseY;

  // A drive key hands the car back to the player, from autopilot or a
  // staged scene: the autopilot is a stand-in, never a trap.
  if (race.autopilot && (input.drive.throttle > 0 || input.drive.brake > 0 || input.drive.steer !== 0)) {
    race.autopilot = false;
  }

  // Any key or click wakes the audio; browsers demand a gesture first.
  if (input.pressed.size > 0 || input.clicked) audio.unlock();

  // Menu keys: Enter starts, arrows pick a car.
  if (race.state === STATE_MENU) {
    if (input.wasPressed('Enter')) {
      audio.unlock();
      startCountdown(race);
    }
    if (input.wasPressed('ArrowLeft') || input.wasPressed('a')) {
      pickCar((ui.selectedCar + CAR_DEFS.length - 1) % CAR_DEFS.length);
    }
    if (input.wasPressed('ArrowRight') || input.wasPressed('d')) {
      pickCar((ui.selectedCar + 1) % CAR_DEFS.length);
    }
  }

  // Buttons under the mouse.
  if (input.clicked) {
    for (const button of renderer.buttons) {
      if (
        input.clickX >= button.rect.x &&
        input.clickX <= button.rect.x + button.rect.w &&
        input.clickY >= button.rect.y &&
        input.clickY <= button.rect.y + button.rect.h
      ) {
        handleButton(button.id);
        break;
      }
    }
  }

  // Pause and restart, wherever the race is.
  if (input.wasPressed('p') || input.wasPressed('P') || input.wasPressed('Escape')) {
    if (race.state === STATE_RACING || race.state === STATE_COUNTDOWN) race.paused = !race.paused;
  }
  if (input.wasPressed('r') || input.wasPressed('R')) {
    if (race.state === STATE_RACING || race.state === STATE_FINISHED || race.state === STATE_COUNTDOWN) {
      race = makeRace(CAR_DEFS[ui.selectedCar]);
      startCountdown(race);
    }
  }
  // Attract-mode autopilot: T hands the player's car to the AI, for the
  // title screen's demo and for hands-free testing.
  if (input.wasPressed('t') || input.wasPressed('T')) {
    race.autopilot = !race.autopilot;
  }

  const events = stepRace(race, input.drive, dt);
  if (events.beep) audio.beep(events.beep, events.go ? 0.4 : 0.14);
  if (events.finish) audio.fanfare();

  const player = race.cars[race.playerIndex];
  if (race.state === STATE_RACING && !race.paused) {
    audio.engine(player.speed / player.def.topSpeed, player.throttle, player.drifting, player.offTrack);
  } else {
    audio.idle();
  }

  if (race.state === STATE_RACING) {
    announce(`Lap ${Math.min(3, Math.floor(race.progress[race.playerIndex]) + 1)} of 3, ${playerPosition(race)} place, ${playerSpeedKmh(race)} kilometres per hour.`);
  }

  renderer.draw(race, ui, dt);
  input.endFrame();
  requestAnimationFrame(frame);
}

// A staged screenshot scene (?shot=start|corner|finish) or the attract
// demo (?demo=1 starts the race with the autopilot driving the player).
// In a staged scene the autopilot drives from the staged spot, so the cars
// stay on the road and the shot catches the race in motion; any drive key
// hands the car back to the player (see frame()).
const shot = params.get('shot');
if (shot) {
  stageShot(race, shot);
  race.autopilot = true;
} else if (params.get('demo') === '1') {
  race.autopilot = true;
  startCountdown(race);
}

// The play-test and any curious player can read the live state here.
window.__senja = {
  race: () => race,
  ui: () => ui,
  state: () => race.state,
  lap: () => Math.min(3, Math.floor(race.progress[race.playerIndex]) + 1),
  position: () => playerPosition(race),
  speedKmh: () => playerSpeedKmh(race),
  progress: () => race.progress[race.playerIndex],
  time: () => race.time,
  start: () => startCountdown(race),
};

requestAnimationFrame(frame);
