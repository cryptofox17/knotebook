import type { Kind } from '../shared/model';
import { get, useBoard } from './store';

/**
 * Small sounds for what you add. Each thing sounds like itself, so you hear what it is. Nothing else makes a sound,
 * except the dice, the end of the timer and the pages of the notebook. All of it is made here; there are no files.
 */
const CHORDS = [
  [261.6, 329.6, 392, 493.9, 587.3],
  [220, 261.6, 329.6, 392, 523.3],
  [174.6, 261.6, 329.6, 440, 523.3],
  [196, 293.7, 329.6, 440, 587.3],
  [164.8, 246.9, 329.6, 392, 493.9],
  [174.6, 220, 349.2, 392, 523.3],
];
let step = 0;

/** Getting ready takes a moment, and that moment must not be the one in which the first note lands. */
let raw: { room: Float32Array[]; noise: Float32Array } | null = null;
const RATE = 48000;
const material = () => (raw ??= {
  // A little room around the notes, so they do not sound like a machine.
  room: [0, 1].map(() => Float32Array.from({ length: RATE * 1.3 }, (_, i) => (Math.random() * 2 - 1) * (1 - i / (RATE * 1.3)) ** 3.2)),
  noise: Float32Array.from({ length: RATE * 2 }, () => Math.random() * 2 - 1),
});
/** Once the first page is there and nobody is waiting for anything. It stays silent until something is added. */
const warmUp = () => setTimeout(() => open(true), 1600);

interface Desk { ctx: AudioContext; out: AudioNode; noise: AudioBuffer }
let desk: Desk | null = null;

const on = () => get().prefs.sound !== false;

function open(early = false): Desk | null {
  if (!on()) return null;
  try {
    if (!desk) {
      const ctx = new AudioContext();
      const { room: air, noise: hiss } = material();
      const room = ctx.createBuffer(2, air[0].length, ctx.sampleRate);
      air.forEach((data, c) => room.getChannelData(c).set(data));
      const noise = ctx.createBuffer(1, hiss.length, ctx.sampleRate);
      noise.getChannelData(0).set(hiss);
      const [out, wet, reverb, limit] = [ctx.createGain(), ctx.createGain(), ctx.createConvolver(), ctx.createDynamicsCompressor()];
      out.gain.value = 0.75;
      wet.gain.value = 0.1;
      reverb.buffer = room;
      out.connect(limit);
      out.connect(reverb).connect(wet).connect(limit);
      limit.connect(ctx.destination);
      desk = { ctx, out, noise };
    }
    if (!early && desk.ctx.state === 'suspended') void desk.ctx.resume();
    return desk;
  } catch {
    return null;
  }
}

/** One soft knock on wood: a round tone, with a short high one on top. */
function note(hz: number, volume = 0.2, delay = 0, length = 0.42) {
  const d = open();
  if (!d) return;
  const at = d.ctx.currentTime + delay;
  for (const [times, loud, long] of [[1, 1, length], [3.98, 0.22, 0.07]] as const) {
    const [tone, gain] = [d.ctx.createOscillator(), d.ctx.createGain()];
    tone.type = 'sine';
    tone.frequency.value = hz * times;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume * loud, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
    tone.connect(gain).connect(d.out);
    tone.start(at);
    tone.stop(at + long + 0.02);
  }
}
/** Something light put down on a desk. */
function thud(volume = 0.22, from = 150, to = 62, delay = 0) {
  const d = open();
  if (!d) return;
  const at = d.ctx.currentTime + delay;
  const [tone, gain] = [d.ctx.createOscillator(), d.ctx.createGain()];
  tone.frequency.setValueAtTime(from, at);
  tone.frequency.exponentialRampToValueAtTime(to, at + 0.07);
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
  tone.connect(gain).connect(d.out);
  tone.start(at);
  tone.stop(at + 0.15);
}
/** Air and friction: paper, a drawer, a zip. The band of noise slides from one pitch to the other. */
function rustle(volume = 0.09, length = 0.2, from = 900, to = 3200, delay = 0, tight = 0.8) {
  const d = open();
  if (!d) return;
  const at = d.ctx.currentTime + delay;
  const [src, band, gain] = [d.ctx.createBufferSource(), d.ctx.createBiquadFilter(), d.ctx.createGain()];
  src.buffer = d.noise;
  band.type = 'bandpass';
  band.Q.value = tight;
  band.frequency.setValueAtTime(from, at);
  band.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + length * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(band).connect(gain).connect(d.out);
  src.start(at, Math.random());
  src.stop(at + length);
}
/** Something small and hard: a key, a shutter, a clock. */
const click = (hz: number, volume = 0.3, delay = 0) => rustle(volume, 0.022, hz, hz * 0.8, delay, 5);
/** A tone that slides: a bubble, a drop, a spring. */
function slide(from: number, to: number, length: number, volume = 0.16, delay = 0, type: OscillatorType = 'sine') {
  const d = open();
  if (!d) return;
  const at = d.ctx.currentTime + delay;
  const [tone, gain] = [d.ctx.createOscillator(), d.ctx.createGain()];
  tone.type = type;
  tone.frequency.setValueAtTime(from, at);
  tone.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.012, length / 3));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length * 1.5);
  tone.connect(gain).connect(d.out);
  tone.start(at);
  tone.stop(at + length * 1.6);
}

/** A small hard cube on the mat: a short click with the hollow ring of plastic, and hardly any weight. */
function knock(volume = 0.3, delay = 0, pitch = 1) {
  rustle(volume * 0.9, 0.012, 3600 * pitch, 2600 * pitch, delay, 1.2);
  slide(1240 * pitch, 1120 * pitch, 0.018, volume * 0.42, delay);
  slide(2050 * pitch, 1900 * pitch, 0.011, volume * 0.26, delay);
  thud(volume * 0.4, 240 * pitch, 110, delay);
}

/** The next note of the tune. */
function next(up = 0) {
  const chord = CHORDS[Math.floor(step / 5) % CHORDS.length];
  // Not straight up and down: 1 3 2 5 4.
  const hz = chord[[0, 2, 1, 4, 3][step % 5]];
  step++;
  return hz * 2 ** up;
}

/** What each thing sounds like when it lands on the board: the thing itself, not a beep. */
const THINGS: Record<Kind, () => void> = {
  // A sheet pulled off a pad, and pressed down.
  note: () => { rustle(0.2, 0.11, 1400, 5200); thud(0.2, 170, 70, 0.1); },
  // A card flicked against the next.
  card: () => { click(4200, 0.42); click(3000, 0.34, 0.055); thud(0.12, 210, 110, 0.06); },
  // Two bubbles.
  topic: () => { slide(240, 620, 0.09, 0.22); slide(340, 880, 0.08, 0.17, 0.09); },
  // A block of wood.
  rect: () => { note(262, 0.3, 0, 0.11); click(1100, 0.2); },
  // Something round and soft.
  ellipse: () => { slide(392, 330, 0.34, 0.2); note(784, 0.05, 0.02, 0.4); },
  // Glass.
  diamond: () => { note(1568, 0.12, 0, 0.7); note(2093, 0.09, 0.05, 0.8); note(3136, 0.05, 0.1, 0.9); },
  // Two keys of a typewriter.
  text: () => { click(2400, 0.5); thud(0.16, 260, 130); click(1900, 0.5, 0.1); thud(0.16, 230, 120, 0.1); },
  // A drawer sliding open.
  section: () => { rustle(0.2, 0.24, 260, 780, 0, 1.4); thud(0.32, 130, 48, 0.22); },
  // Three quick strokes.
  sketch: () => { rustle(0.16, 0.075, 2200, 3600); rustle(0.16, 0.075, 3600, 2200, 0.085); rustle(0.16, 0.1, 2200, 4200, 0.17); },
  // A drop of paint.
  color: () => { slide(1300, 420, 0.045, 0.2); slide(420, 1500, 0.07, 0.17, 0.05); },
  // Peeled off, and stuck on.
  sticker: () => { rustle(0.17, 0.15, 700, 6000, 0, 2); thud(0.24, 320, 120, 0.15); note(1175, 0.09, 0.16, 0.3); },
  // A shutter.
  image: () => { click(3400, 0.5); rustle(0.1, 0.05, 1600, 900, 0.02); click(1700, 0.5, 0.085); },
  // A zip.
  web: () => { rustle(0.16, 0.16, 900, 6500, 0, 5); note(1047, 0.1, 0.15, 0.3); },
  // Tick, tock.
  timer: () => { note(1319, 0.13, 0, 0.05); click(2800, 0.3); note(988, 0.13, 0.19, 0.05); click(2100, 0.3, 0.19); },
  // Two of them put down on the mat.
  dice: () => { knock(0.34); knock(0.24, 0.075, 1.12); },
};

let before = 0;
/** Many at once sound as one. */
function crowded(force = false) {
  const now = performance.now();
  if (!on() || (now - before < 45 && !force)) return true;
  before = now;
  return false;
}
export function playThing(kind: Kind) {
  if (!crowded()) THINGS[kind]();
}
export function play(sound: 'many' | 'done' | 'roll') {
  if (crowded(sound !== 'many')) return;
  if (sound === 'many') for (let i = 0; i < 4; i++) note(next(1), 0.13, i * 0.055, 0.3);
  // Time is up.
  else if (sound === 'done') for (const [i, up] of [1, 1, 2, 2].entries()) note(next(up), 0.17, i * 0.13, 0.9);
  else {
    // Shaken in the hand, thrown, and then every bounce lower and sooner than the last. In step with what you see.
    for (let i = 0; i < 6; i++) knock(0.07 + Math.random() * 0.05, i * 0.045 + Math.random() * 0.015, 1.25 + Math.random() * 0.3);
    for (const [t, loud] of [[0.47, 1], [0.6, 0.62], [0.695, 0.4], [0.755, 0.25], [0.79, 0.16], [0.812, 0.1]]) knock(0.5 * loud, t, 0.94 + Math.random() * 0.14);
  }
}

/** Soft paper: air with the highs taken off, and small uneven creases in it instead of one smooth hiss. */
function paper(volume: number, length: number, from: number, to: number, delay: number) {
  const d = open();
  if (!d) return;
  const at = d.ctx.currentTime + delay;
  const [src, low, high, gain] = [d.ctx.createBufferSource(), d.ctx.createBiquadFilter(), d.ctx.createBiquadFilter(), d.ctx.createGain()];
  src.buffer = d.noise;
  src.playbackRate.value = 0.7;
  high.type = 'highpass';
  high.frequency.value = 260;
  low.type = 'lowpass';
  low.Q.value = 0.3;
  low.frequency.setValueAtTime(from, at);
  low.frequency.exponentialRampToValueAtTime(to, at + length);
  const steps = 28;
  const curve = Float32Array.from({ length: steps }, (_, i) => volume * Math.sin((Math.PI * i) / (steps - 1)) ** 1.6 * (0.45 + 0.55 * Math.random()));
  curve[0] = curve[steps - 1] = 0;
  gain.gain.setValueAtTime(0, at);
  gain.gain.setValueCurveAtTime(curve, at, length);
  src.connect(high).connect(low).connect(gain).connect(d.out);
  src.start(at, Math.random());
  src.stop(at + length + 0.02);
}

let turned = 0;
/** Pages turning over: one breath of paper, hardly there. The same for one page or many, and never twice in a row. */
export function turnSound(pages: number) {
  const now = performance.now();
  if (!pages || now - turned < 350 || crowded(true)) return;
  turned = now;
  paper(0.034, 0.46, 650, 1500, 0.04);
}

/** A pencil on paper: louder the faster it goes, silent when it stops. */
let pencil: { gain: GainNode; band: BiquadFilterNode; stop: () => void } | null = null;
let quiet = 0;
export function scratch(speed: number, rubber = false) {
  const d = open();
  if (!d) return;
  if (!pencil) {
    const [src, band, gain] = [d.ctx.createBufferSource(), d.ctx.createBiquadFilter(), d.ctx.createGain()];
    src.buffer = d.noise;
    src.loop = true;
    band.type = 'bandpass';
    band.Q.value = 0.7;
    gain.gain.value = 0;
    src.connect(band).connect(gain).connect(d.out);
    src.start(0, Math.random());
    pencil = { gain, band, stop: () => { gain.gain.setTargetAtTime(0, d.ctx.currentTime, 0.03); src.stop(d.ctx.currentTime + 0.2); } };
  }
  const now = d.ctx.currentTime;
  pencil.gain.gain.setTargetAtTime(Math.min(0.11, speed * 0.004), now, 0.02);
  pencil.band.frequency.setTargetAtTime((rubber ? 500 : 2300) + Math.min(1500, speed * 40), now, 0.03);
  clearTimeout(quiet);
  quiet = window.setTimeout(() => pencil?.gain.gain.setTargetAtTime(0, d.ctx.currentTime, 0.04), 60);
}
export function lift() {
  pencil?.stop();
  pencil = null;
}

/** Listens to the board itself, so whatever way something is added, by mouse or by key, it sounds the same.
    Only adding makes a sound. Moving, connecting and changing things stay quiet. */
export function followBoard() {
  warmUp();
  useBoard.subscribe((s, was) => {
    // Undo brings things back, but that is not adding.
    if (s.doc.nodes === was.doc.nodes || s.boardId !== was.boardId || s.past.length < was.past.length) return;
    const made = Object.values(s.doc.nodes).filter((n) => !was.doc.nodes[n.id]);
    if (made.length > 2) play('many');
    else if (made.length) playThing(made[0].kind);
  });
}
