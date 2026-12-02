// audio.js — every sound is synthesized live with WebAudio.
//
// No audio files ship with the game: the engine is two detuned oscillators
// through a low-pass filter, the skid is looped noise through a band-pass,
// and the countdown beeps and the finish fanfare are short scheduled notes.
// Everything is guarded, so a browser with no audio (or a muted tab) simply
// plays silent and the game carries on.

/** Make the sound layer. Nothing starts until `unlock()` runs on a gesture. */
export function makeAudio() {
  const audio = {
    ctx: null,
    master: null,
    engineOscA: null,
    engineOscB: null,
    engineFilter: null,
    engineGain: null,
    skidSource: null,
    skidFilter: null,
    skidGain: null,
    unlocked: false,
  };

  /** Create the context and the always-on nodes, from a user gesture. */
  audio.unlock = () => {
    if (audio.unlocked) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audio.ctx = ctx;
      audio.master = ctx.createGain();
      audio.master.gain.value = 0.5;
      audio.master.connect(ctx.destination);

      // Engine: a sawtooth and a square a fifth apart, filtered low.
      audio.engineFilter = ctx.createBiquadFilter();
      audio.engineFilter.type = 'lowpass';
      audio.engineFilter.frequency.value = 700;
      audio.engineFilter.Q.value = 2;
      audio.engineGain = ctx.createGain();
      audio.engineGain.gain.value = 0;
      audio.engineOscA = ctx.createOscillator();
      audio.engineOscA.type = 'sawtooth';
      audio.engineOscA.frequency.value = 70;
      audio.engineOscB = ctx.createOscillator();
      audio.engineOscB.type = 'square';
      audio.engineOscB.frequency.value = 105;
      audio.engineOscA.connect(audio.engineFilter);
      audio.engineOscB.connect(audio.engineFilter);
      audio.engineFilter.connect(audio.engineGain);
      audio.engineGain.connect(audio.master);
      audio.engineOscA.start();
      audio.engineOscB.start();

      // Skid: white noise through a band-pass, silent until a drift asks.
      const len = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      audio.skidSource = ctx.createBufferSource();
      audio.skidSource.buffer = buffer;
      audio.skidSource.loop = true;
      audio.skidFilter = ctx.createBiquadFilter();
      audio.skidFilter.type = 'bandpass';
      audio.skidFilter.frequency.value = 900;
      audio.skidFilter.Q.value = 0.8;
      audio.skidGain = ctx.createGain();
      audio.skidGain.gain.value = 0;
      audio.skidSource.connect(audio.skidFilter);
      audio.skidFilter.connect(audio.skidGain);
      audio.skidGain.connect(audio.master);
      audio.skidSource.start();

      audio.unlocked = true;
      if (ctx.state === 'suspended') void ctx.resume();
    } catch {
      // No audio on this machine: the game stays silent, never broken.
      audio.ctx = null;
    }
  };

  /** Follow the player's car: pitch and loudness track speed and throttle. */
  audio.engine = (speedRatio, throttle, drifting, offTrack) => {
    if (!audio.ctx || !audio.unlocked) return;
    const t = audio.ctx.currentTime;
    const rpm = 55 + speedRatio * 240 + throttle * 22;
    audio.engineOscA.frequency.setTargetAtTime(rpm, t, 0.06);
    audio.engineOscB.frequency.setTargetAtTime(rpm * 1.5, t, 0.06);
    audio.engineFilter.frequency.setTargetAtTime(500 + speedRatio * 1600, t, 0.1);
    const gain = 0.045 + speedRatio * 0.05 + throttle * 0.02;
    audio.engineGain.gain.setTargetAtTime(gain, t, 0.08);
    const skid = drifting ? 0.11 : offTrack ? 0.05 : 0;
    audio.skidGain.gain.setTargetAtTime(skid, t, 0.05);
  };

  /** One short beep, for the countdown lights. */
  audio.beep = (freq, duration = 0.14) => {
    if (!audio.ctx || !audio.unlocked) return;
    try {
      const ctx = audio.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.22, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audio.master);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      /* silent */
    }
  };

  /** A little rising arpeggio for the finish. */
  audio.fanfare = () => {
    if (!audio.ctx || !audio.unlocked) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      setTimeout(() => audio.beep(freq, 0.32), i * 130);
    });
  };

  /** Duck the engine while a menu is up. */
  audio.idle = () => {
    if (!audio.ctx || !audio.unlocked) return;
    const t = audio.ctx.currentTime;
    audio.engineGain.gain.setTargetAtTime(0.015, t, 0.1);
    audio.skidGain.gain.setTargetAtTime(0, t, 0.1);
  };

  return audio;
}
