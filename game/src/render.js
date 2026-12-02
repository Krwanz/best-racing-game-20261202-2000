// render.js — everything the player sees, drawn on one canvas.
//
// A dusk-lit top-down view: the camera follows the player's car, the track
// is a ribbon of asphalt with red-and-white curbs, the start line is a
// chequered band, and the HUD keeps the lap, the position, the speed and a
// minimap off the road itself. Menus are drawn on the same canvas and their
// buttons are real rectangles the mouse can click.

import { CAR_DEFS, speedKmh } from './car.js';
import { STATE_COUNTDOWN, STATE_FINISHED, STATE_MENU, STATE_RACING, TOTAL_LAPS, formatTime, playerLap, playerPosition, playerSpeedKmh } from './race.js';
import { SAMPLE_COUNT, TRACK_HALF_WIDTH, nearestSample, sampleHeading, samplePoint, trackBounds } from './track.js';
import { hitRect } from './input.js';

/** The canvas's logical size: screenshots are 1280 x 720. */
export const VIEW_W = 1280;
export const VIEW_H = 720;

/** A tiny deterministic PRNG, so the scenery never changes between runs. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Scenery, placed once with the seeded PRNG: grass speckles and trees kept
// clear of the road (a tree within 130 px of the centreline is rejected).
const rng = mulberry32(20261202);
const SPECKLES = [];
for (let i = 0; i < 420; i++) {
  SPECKLES.push({ x: rng() * 3600, y: rng() * 2400, r: 1 + rng() * 2.4, warm: rng() > 0.6 });
}
const TREES = [];
for (let i = 0; i < 260; i++) {
  const x = rng() * 3600;
  const y = rng() * 2400;
  if (nearestSample(x, y, 0).distance > 150) {
    TREES.push({ x, y, r: 9 + rng() * 9, tone: rng() });
  }
}

const BOUNDS = trackBounds();

/** Ordinal suffixes for the position readout: 1st, 2nd, 3rd, 4th. */
function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

/** Make the renderer for a canvas. */
export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const renderer = {
    ctx,
    /** Buttons drawn this frame: { id, rect, label } — main.js clicks them. */
    buttons: [],
    /** Where the camera is looking, in world pixels. */
    camX: 500,
    camY: 1900,
    zoom: 0.9,
  };

  /** The track as one path, for stroking the road and its curbs. */
  function trackPath() {
    const path = new Path2D();
    const p0 = samplePoint(0);
    path.moveTo(p0.x, p0.y);
    for (let i = 1; i <= SAMPLE_COUNT; i++) {
      const p = samplePoint(i);
      path.lineTo(p.x, p.y);
    }
    path.closePath();
    return path;
  }

  /** The chequered start/finish band across the road at sample 0. */
  function drawStartLine() {
    const heading = sampleHeading(0);
    const p = samplePoint(0);
    const nx = Math.cos(heading + Math.PI / 2);
    const ny = Math.sin(heading + Math.PI / 2);
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    const cols = 8;
    const rows = 2;
    const cellW = (TRACK_HALF_WIDTH * 2) / cols;
    const cellH = 9;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(heading);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f5f5' : '#141414';
        ctx.fillRect(-TRACK_HALF_WIDTH + c * cellW, -cellH + r * cellH, cellW, cellH);
      }
    }
    ctx.restore();
    void nx;
    void ny;
    void fx;
    void fy;
  }

  /** One car, drawn top-down: body, nose stripe, cockpit, rear wing, number. */
  function drawCar(car, isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    const L = 46;
    const W = 22;
    // Soft shadow under the car.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(2, 3, L, W, 7);
    ctx.fill();
    // Body with a darker edge, so each silhouette reads at a glance.
    ctx.fillStyle = car.def.dark;
    roundRect(-L / 2, -W / 2, L, W, 7);
    ctx.fill();
    ctx.fillStyle = car.def.color;
    roundRect(-L / 2 + 1.5, -W / 2 + 1.5, L - 3, W - 3, 6);
    ctx.fill();
    // Nose stripe and rear wing.
    ctx.fillStyle = car.def.accent;
    ctx.fillRect(L / 2 - 9, -W / 2 + 3, 6, W - 6);
    ctx.fillStyle = car.def.dark;
    ctx.fillRect(-L / 2 - 2, -W / 2 - 2, 5, W + 4);
    // Cockpit and driver.
    ctx.fillStyle = '#101418';
    roundRect(-4, -7, 14, 14, 5);
    ctx.fill();
    ctx.fillStyle = '#e8f4ff';
    roundRect(1, -5, 6, 10, 3);
    ctx.fill();
    // Front wheels hint the steering angle.
    ctx.fillStyle = '#0c0c0c';
    const steer = car.steerVisual * 0.4;
    ctx.save();
    ctx.translate(L / 2 - 8, -W / 2 - 2);
    ctx.rotate(steer);
    ctx.fillRect(-5, -2.5, 10, 5);
    ctx.restore();
    ctx.save();
    ctx.translate(L / 2 - 8, W / 2 + 2);
    ctx.rotate(steer);
    ctx.fillRect(-5, -2.5, 10, 5);
    ctx.restore();
    ctx.restore();
    // The player's car wears a small marker so it is never lost in a pack.
    if (isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - 34);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(-7, -4);
      ctx.lineTo(7, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  /** A rounded rectangle path, filled by the caller. */
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** The whole world: dusk grass, trees, road, marks, dust, cars. */
  function drawWorld(race) {
    const player = race.cars[race.playerIndex];
    // Dusk grass, warmer toward the sunset edge of the map.
    const g = ctx.createLinearGradient(0, BOUNDS.minY, 0, BOUNDS.maxY);
    g.addColorStop(0, '#3d2b4d');
    g.addColorStop(0.45, '#2c4630');
    g.addColorStop(1, '#243d2a');
    ctx.fillStyle = g;
    // Far wider than the track, so the camera never finds bare page behind it.
    ctx.fillRect(BOUNDS.minX - 2000, BOUNDS.minY - 2000, BOUNDS.maxX - BOUNDS.minX + 4000, BOUNDS.maxY - BOUNDS.minY + 4000);
    // Warm sunset glow low on the map, near the start straight.
    const glow = ctx.createRadialGradient(1800, 2350, 60, 1800, 2350, 1500);
    glow.addColorStop(0, 'rgba(255, 138, 61, 0.20)');
    glow.addColorStop(1, 'rgba(255, 138, 61, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(BOUNDS.minX - 2000, BOUNDS.minY - 2000, BOUNDS.maxX - BOUNDS.minX + 4000, BOUNDS.maxY - BOUNDS.minY + 4000);
    for (const s of SPECKLES) {
      ctx.fillStyle = s.warm ? 'rgba(255, 190, 110, 0.10)' : 'rgba(255, 255, 255, 0.05)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const t of TREES) {
      ctx.fillStyle = t.tone > 0.5 ? '#1d331f' : '#24401f';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 190, 110, 0.12)';
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    const path = trackPath();
    // Curbs: red and white dashes peeking out from under the asphalt.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 12;
    ctx.setLineDash([46, 46]);
    ctx.stroke(path);
    ctx.strokeStyle = '#e8e4da';
    ctx.setLineDash([46, 46]);
    ctx.lineDashOffset = 46;
    ctx.stroke(path);
    ctx.setLineDash([]);
    // Asphalt.
    ctx.strokeStyle = '#3a3f4a';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2;
    ctx.stroke(path);
    // Centre dashes.
    ctx.strokeStyle = 'rgba(232, 228, 218, 0.5)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 34]);
    ctx.stroke(path);
    ctx.setLineDash([]);
    drawStartLine();

    // Tyre marks left by drifting cars, fading with time.
    for (const mark of race.tyreMarks) {
      ctx.save();
      ctx.translate(mark.x, mark.y);
      ctx.rotate(mark.angle);
      ctx.fillStyle = `rgba(12, 12, 14, ${0.5 * mark.life})`;
      ctx.fillRect(-7, -2.5, 14, 5);
      ctx.restore();
    }
    // Dust puffs.
    for (const p of race.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, (p.life / p.maxLife) * 0.45);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - p.life / p.maxLife), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    for (let i = 0; i < race.cars.length; i++) {
      drawCar(race.cars[i], i === race.playerIndex);
    }
    void player;
  }

  /** The minimap: the whole loop, the finish tick, and a dot per car. */
  function drawMinimap(race) {
    const w = 216;
    const h = 132;
    const x = VIEW_W - w - 18;
    const y = VIEW_H - h - 18;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 10, 18, 0.72)';
    roundRect(x - 8, y - 8, w + 16, h + 16, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const spanX = BOUNDS.maxX - BOUNDS.minX;
    const spanY = BOUNDS.maxY - BOUNDS.minY;
    const scale = Math.min(w / spanX, h / spanY);
    const ox = x + (w - spanX * scale) / 2;
    const oy = y + (h - spanY * scale) / 2;
    const mapX = (wx) => ox + (wx - BOUNDS.minX) * scale;
    const mapY = (wy) => oy + (wy - BOUNDS.minY) * scale;
    ctx.strokeStyle = '#8a93a5';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const p0 = samplePoint(0);
    ctx.moveTo(mapX(p0.x), mapY(p0.y));
    for (let i = 1; i <= SAMPLE_COUNT; i++) {
      const p = samplePoint(i);
      ctx.lineTo(mapX(p.x), mapY(p.y));
    }
    ctx.closePath();
    ctx.stroke();
    // The finish line, as a chequered tick on the loop.
    const fp = samplePoint(0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mapX(fp.x) - 4, mapY(fp.y) - 4, 8, 8);
    ctx.fillStyle = '#111111';
    ctx.fillRect(mapX(fp.x) - 4, mapY(fp.y) - 4, 4, 4);
    ctx.fillRect(mapX(fp.x), mapY(fp.y), 4, 4);
    for (let i = 0; i < race.cars.length; i++) {
      const car = race.cars[i];
      ctx.fillStyle = car.def.color;
      ctx.beginPath();
      ctx.arc(mapX(car.x), mapY(car.y), i === race.playerIndex ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SENJA CIRCUIT', x, y - 14);
    ctx.restore();
  }

  /** Speed lines at the frame's edges when the car is flat out. */
  function drawSpeedLines(race) {
    const player = race.cars[race.playerIndex];
    const ratio = player.speed / player.def.topSpeed;
    if (ratio < 0.72 || race.state !== STATE_RACING) return;
    const alpha = Math.min(0.35, (ratio - 0.72) * 1.2);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const edge = i % 2 === 0;
      const yPos = ((i * 97 + performance.now() * 0.9) % 720);
      const len = 40 + ratio * 60;
      ctx.beginPath();
      if (edge) {
        ctx.moveTo(0, yPos);
        ctx.lineTo(len, yPos);
      } else {
        ctx.moveTo(VIEW_W, yPos);
        ctx.lineTo(VIEW_W - len, yPos);
      }
      ctx.stroke();
    }
  }

  /** The race HUD: lap, position, clock, speed, minimap, messages. */
  function drawHUD(race) {
    const player = race.cars[race.playerIndex];
    const lap = playerLap(race);
    const pos = playerPosition(race);
    ctx.textBaseline = 'alphabetic';

    // Top-left: lap and position.
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(10, 10, 18, 0.66)';
    roundRect(16, 14, 250, 74, 10);
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.fillText(`LAP ${lap}/${TOTAL_LAPS}`, 30, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(ordinal(pos), 178, 48);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(`TIME ${formatTime(race.time)}`, 30, 74);
    ctx.fillText(player.bestLap === null ? 'BEST --:--.---' : `BEST ${formatTime(player.bestLap)}`, 150, 74);

    // Top-right: the speed readout.
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(10, 10, 18, 0.66)';
    roundRect(VIEW_W - 226, 14, 210, 74, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText(String(playerSpeedKmh(race)), VIEW_W - 76, 56);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText('km/h', VIEW_W - 30, 56);
    // A thin speed bar under the number.
    const ratio = player.speed / player.def.topSpeed;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(VIEW_W - 206, 68, 170, 6);
    ctx.fillStyle = ratio > 0.85 ? '#ff5a3c' : '#ffd23f';
    ctx.fillRect(VIEW_W - 206, 68, 170 * Math.min(1, ratio), 6);

    // Centre message (lap times, warnings), fading.
    if (race.message && race.messageTime > 0) {
      ctx.textAlign = 'center';
      ctx.globalAlpha = Math.min(1, race.messageTime);
      ctx.font = '800 30px system-ui, sans-serif';
      ctx.fillStyle = '#ffd23f';
      ctx.fillText(race.message, VIEW_W / 2, 128);
      ctx.globalAlpha = 1;
    }

    // Bottom-left: the keys, small and out of the way.
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('Arrows / WASD drive · S brake · Space drift · P pause · R restart', 18, VIEW_H - 16);

    drawMinimap(race);
  }

  /** The three countdown lights, and the green GO that follows them. */
  function drawCountdown(race) {
    const cx = VIEW_W / 2;
    const cy = 250;
    if (race.state === STATE_COUNTDOWN) {
      ctx.fillStyle = 'rgba(10, 10, 18, 0.72)';
      roundRect(cx - 150, cy - 46, 300, 92, 12);
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        const lit = race.countdownStep >= i;
        ctx.fillStyle = lit ? '#ff3b30' : '#3a2020';
        ctx.beginPath();
        ctx.arc(cx - 96 + i * 96, cy, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    if (race.state === STATE_RACING && race.time < 0.9) {
      ctx.textAlign = 'center';
      ctx.font = '800 64px system-ui, sans-serif';
      ctx.fillStyle = '#7dff5a';
      ctx.fillText('GO!', cx, cy + 130);
    }
  }

  /** One menu button; registers itself for clicks and returns its rect. */
  function drawButton(id, rect, label, opts = {}) {
    const selected = !!opts.selected;
    const hover = hitRect(renderer.mouseX, renderer.mouseY, rect);
    ctx.fillStyle = selected ? '#ffd23f' : hover ? '#3d4356' : 'rgba(16, 16, 26, 0.85)';
    roundRect(rect.x, rect.y, rect.w, rect.h, 10);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffd23f' : 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    ctx.fillStyle = selected ? '#1a1a22' : '#ffffff';
    ctx.font = `800 ${opts.fontSize || 20}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
    renderer.buttons.push({ id, rect, label });
    return rect;
  }

  /** The title screen: name, car choice, start. */
  function drawMenu(race, ui) {
    ctx.fillStyle = 'rgba(12, 8, 24, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb347';
    ctx.font = '800 76px system-ui, sans-serif';
    ctx.fillText('SENJA CIRCUIT', VIEW_W / 2, 148);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText('Three laps at dusk. Three rivals. One sunset straight.', VIEW_W / 2, 192);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText('Pick your car — each one drives differently — then take the green light.', VIEW_W / 2, 224);

    // Car cards.
    const cardW = 250;
    const cardH = 150;
    const gap = 28;
    const totalW = CAR_DEFS.length * cardW + (CAR_DEFS.length - 1) * gap;
    let x = (VIEW_W - totalW) / 2;
    const y = 268;
    CAR_DEFS.forEach((def, i) => {
      const selected = ui.selectedCar === i;
      const rect = { x, y, w: cardW, h: cardH };
      ctx.fillStyle = selected ? 'rgba(255, 210, 63, 0.16)' : 'rgba(16, 16, 26, 0.82)';
      roundRect(rect.x, rect.y, rect.w, rect.h, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffd23f' : 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.stroke();
      // A top-down sketch of the car, drawn with its own colours.
      ctx.save();
      ctx.translate(rect.x + rect.w / 2, rect.y + 52);
      ctx.fillStyle = def.dark;
      roundRect(-52, -15, 104, 30, 9);
      ctx.fill();
      ctx.fillStyle = def.color;
      roundRect(-50, -13, 100, 26, 8);
      ctx.fill();
      ctx.fillStyle = def.accent;
      ctx.fillRect(32, -10, 12, 20);
      ctx.fillStyle = '#101418';
      roundRect(-8, -9, 18, 18, 5);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText(def.name.toUpperCase(), rect.x + rect.w / 2, rect.y + 100);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText(def.blurb, rect.x + rect.w / 2, rect.y + 126);
      renderer.buttons.push({ id: `car-${i}`, rect, label: def.name });
      x += cardW + gap;
    });

    drawButton('start', { x: VIEW_W / 2 - 150, y: 462, w: 300, h: 62 }, 'START RACE', { fontSize: 26 });
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText('Arrows / WASD to drive · S to brake · Space to drift · P to pause', VIEW_W / 2, 566);
    ctx.fillText('No downloads, no sign-in — just you, the sunset, and the hairpin.', VIEW_W / 2, 592);
  }

  /** The results table after the finish. */
  function drawFinished(race, ui) {
    ctx.fillStyle = 'rgba(12, 8, 24, 0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const results = race.results;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '800 54px system-ui, sans-serif';
    const title = results.playerPlace === 1 ? 'YOU WIN THE SUNSET!' : `FINISH — ${ordinal(results.playerPlace)} PLACE`;
    ctx.fillText(title, VIEW_W / 2, 120);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(`Your time ${formatTime(results.playerTime)} · Best lap ${formatTime(results.playerBest)}`, VIEW_W / 2, 160);

    const tableW = 560;
    const rowH = 52;
    const tableX = (VIEW_W - tableW) / 2;
    const tableY = 196;
    ctx.fillStyle = 'rgba(16, 16, 26, 0.85)';
    roundRect(tableX, tableY, tableW, rowH * results.rows.length + 16, 12);
    ctx.fill();
    results.rows.forEach((row, i) => {
      const y = tableY + 8 + i * rowH;
      ctx.textAlign = 'left';
      ctx.fillStyle = row.isPlayer ? '#ffd23f' : '#ffffff';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText(`${row.place}.`, tableX + 24, y + 34);
      ctx.fillStyle = row.color;
      ctx.beginPath();
      ctx.arc(tableX + 84, y + 26, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = row.isPlayer ? '#ffd23f' : '#ffffff';
      ctx.fillText(row.name + (row.isPlayer ? '  (YOU)' : ''), tableX + 106, y + 34);
      ctx.textAlign = 'right';
      ctx.font = '600 20px system-ui, sans-serif';
      ctx.fillText(formatTime(row.total), tableX + tableW - 24, y + 34);
      if (i < results.rows.length - 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.beginPath();
        ctx.moveTo(tableX + 16, y + rowH);
        ctx.lineTo(tableX + tableW - 16, y + rowH);
        ctx.stroke();
      }
    });
    drawButton('again', { x: VIEW_W / 2 - 310, y: 560, w: 290, h: 56 }, 'RACE AGAIN', { fontSize: 22 });
    drawButton('menu', { x: VIEW_W / 2 + 20, y: 560, w: 290, h: 56 }, 'CHANGE CAR', { fontSize: 22 });
    void ui;
  }

  /** The pause veil. */
  function drawPaused() {
    ctx.fillStyle = 'rgba(10, 10, 18, 0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.fillText('Press P to keep racing', VIEW_W / 2, VIEW_H / 2 + 32);
  }

  /** Move the camera toward the player, with a look-ahead and a little shake. */
  function updateCamera(race, dt) {
    const player = race.cars[race.playerIndex];
    const look = 90;
    const tx = player.x + Math.cos(player.angle) * look;
    const ty = player.y + Math.sin(player.angle) * look;
    const k = Math.min(1, dt * 4);
    renderer.camX += (tx - renderer.camX) * k;
    renderer.camY += (ty - renderer.camY) * k;
    const speedRatio = player.speed / player.def.topSpeed;
    const shake = (player.offTrack ? 3.2 : 0) + Math.max(0, speedRatio - 0.8) * 6;
    renderer.shakeX = (Math.random() - 0.5) * shake;
    renderer.shakeY = (Math.random() - 0.5) * shake;
    renderer.zoom = 0.9 - Math.max(0, speedRatio - 0.5) * 0.12;
  }

  /**
   * Draw one frame. `ui` is { selectedCar, mouseX, mouseY } from main.js.
   * Buttons are rebuilt every frame, so clicks always match what is shown.
   */
  renderer.draw = (race, ui, dt) => {
    renderer.mouseX = ui.mouseX;
    renderer.mouseY = ui.mouseY;
    renderer.buttons = [];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);

    if (race.state === STATE_MENU) {
      // The menu looks over the track, parked on the start line.
      updateCamera(race, dt);
      ctx.save();
      ctx.translate(VIEW_W / 2, VIEW_H / 2);
      ctx.scale(renderer.zoom, renderer.zoom);
      ctx.translate(-renderer.camX + (renderer.shakeX || 0), -renderer.camY + (renderer.shakeY || 0));
      drawWorld(race);
      ctx.restore();
      drawMenu(race, ui);
      return;
    }

    updateCamera(race, dt);
    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H / 2);
    ctx.scale(renderer.zoom, renderer.zoom);
    ctx.translate(-renderer.camX + (renderer.shakeX || 0), -renderer.camY + (renderer.shakeY || 0));
    drawWorld(race);
    ctx.restore();

    drawSpeedLines(race);
    drawHUD(race);
    if (race.state === STATE_COUNTDOWN || (race.state === STATE_RACING && race.time < 0.9)) drawCountdown(race);
    if (race.state === STATE_FINISHED) drawFinished(race, ui);
    if (race.paused) drawPaused();
  };

  return renderer;
}

/** Speed of one car for the HUD, in km/h. */
export function carSpeedKmh(car) {
  return speedKmh(car);
}
