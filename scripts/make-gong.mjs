// Writes public/gong.wav, the sound at the end of a goal timer: a low bowl,
// struck softly. Synthesised, so there is no licence to track. One file for both
// sides: the browser plays /gong.wav, GoalTimer.java the same file from the
// APK's assets (wav is stored uncompressed there, which MediaPlayer needs).
//
//   node scripts/make-gong.mjs
import { writeFileSync } from "node:fs";

const RATE = 22050;
// GoalTimer.java plays this inside a broadcast, which Android ends after 10 s
const SECONDS = 7.5;
const BASE = 174;
// [ratio, level, seconds to fade to 1/e]; pairs a hair apart beat slowly
const PARTIALS = [
  [1, 1, 2.6],
  [1.004, 0.6, 2.6],
  [2.01, 0.45, 2.0],
  [2.74, 0.32, 1.5],
  [2.752, 0.2, 1.5],
  [4.16, 0.14, 0.9],
  [5.43, 0.08, 0.6],
];

const n = Math.round(RATE * SECONDS);
const out = new Float64Array(n);
for (const [ratio, level, fade] of PARTIALS) {
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[i] += level * Math.exp(-t / fade) * Math.sin(2 * Math.PI * BASE * ratio * t);
  }
}
let peak = 0;
for (let i = 0; i < n; i++) {
  const t = i / RATE;
  // 40 ms in, so it swells instead of clicking; the last second goes to silence
  out[i] *= Math.min(1, t / 0.04) * Math.min(1, (SECONDS - t) / 1);
  peak = Math.max(peak, Math.abs(out[i]));
}
const wav = Buffer.alloc(44 + n * 2);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + n * 2, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(1, 22); // mono
wav.writeUInt32LE(RATE, 24);
wav.writeUInt32LE(RATE * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round((out[i] / peak) * 0.6 * 32767), 44 + i * 2);
writeFileSync(new URL("../public/gong.wav", import.meta.url), wav);
console.log(`gong.wav: ${(wav.length / 1024).toFixed(0)} KB`);
