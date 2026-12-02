// input.js — keyboard and mouse, kept in one place.
//
// Arrow keys / WASD drive, Space is the handbrake, P pauses, R restarts,
// Enter starts. The mouse clicks the menu buttons. Every key the game
// listens to is preventDefaulted so the page never scrolls mid-race.

/** Keys the game claims (so the browser does not scroll or act on them). */
const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ' ',
  'w',
  'a',
  's',
  'd',
  'W',
  'A',
  'S',
  'D',
  'p',
  'P',
  'r',
  'R',
  'Enter',
  'Escape',
  't',
  'T',
]);

/** Make the input state for a canvas. Call `poll()` once a frame. */
export function makeInput(canvas) {
  const input = {
    keys: new Set(),
    mouseX: 0,
    mouseY: 0,
    mouseDown: false,
    clicked: false,
    clickX: 0,
    clickY: 0,
    /** The drive state the race reads: steer -1..1, throttle, brake, handbrake. */
    drive: { steer: 0, throttle: 0, brake: 0, handbrake: false },
    /** Keys pressed since the last poll (edge-triggered actions read these). */
    pressed: new Set(),
  };

  const rectOf = () => canvas.getBoundingClientRect();
  const scaleX = () => canvas.width / rectOf().width;
  const scaleY = () => canvas.height / rectOf().height;

  window.addEventListener('keydown', (e) => {
    if (GAME_KEYS.has(e.key)) e.preventDefault();
    if (!e.repeat) {
      input.keys.add(e.key);
      input.pressed.add(e.key);
    }
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.key);
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
  });

  canvas.addEventListener('mousemove', (e) => {
    const r = rectOf();
    input.mouseX = (e.clientX - r.left) * scaleX();
    input.mouseY = (e.clientY - r.top) * scaleY();
  });
  canvas.addEventListener('mousedown', (e) => {
    const r = rectOf();
    input.mouseX = (e.clientX - r.left) * scaleX();
    input.mouseY = (e.clientY - r.top) * scaleY();
    input.mouseDown = true;
    input.clicked = true;
    input.clickX = input.mouseX;
    input.clickY = input.mouseY;
  });
  window.addEventListener('mouseup', () => {
    input.mouseDown = false;
  });

  /** Refresh the drive state from the held keys; call once per frame. */
  input.poll = () => {
    const k = input.keys;
    const left = k.has('ArrowLeft') || k.has('a') || k.has('A');
    const right = k.has('ArrowRight') || k.has('d') || k.has('D');
    const up = k.has('ArrowUp') || k.has('w') || k.has('W');
    const down = k.has('ArrowDown') || k.has('s') || k.has('S');
    input.drive.steer = (left ? -1 : 0) + (right ? 1 : 0);
    input.drive.throttle = up ? 1 : 0;
    input.drive.brake = down ? 1 : 0;
    input.drive.handbrake = k.has(' ');
  };

  /** True when `key` was pressed since the last call to `endFrame`. */
  input.wasPressed = (key) => input.pressed.has(key);

  /** Clear the edge-triggered state; call at the end of each frame. */
  input.endFrame = () => {
    input.pressed.clear();
    input.clicked = false;
  };

  return input;
}

/** True when the point (x, y) is inside a rectangle. */
export function hitRect(x, y, rect) {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}
