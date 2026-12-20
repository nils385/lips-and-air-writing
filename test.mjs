// Run: node test.mjs   (checks the recognizers with simulated input)
import assert from "node:assert";
import { LetterRecognizer, BUILT_IN_SHAPES, AirWriter, penIsDown, recognizeWord, findWords } from "./recog.js";

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

function wobbly(strokes, noise = 0.05) {
  // the hand drifts smoothly (corner points move), plus a little jitter
  const sx = 0.8 + rnd() * 0.4, sy = 0.8 + rnd() * 0.4, slant = (rnd() - 0.5) * 0.25;
  return strokes.map((s) => {
    const v = s.map(([x, y]) => [x + gauss() * noise, y + gauss() * noise]);
    const out = [];
    for (let i = 1; i < v.length; i++) {
      for (let k = 0; k < 6; k++) {
        const t = k / 6;
        const x = v[i - 1][0] + (v[i][0] - v[i - 1][0]) * t, y = v[i - 1][1] + (v[i][1] - v[i - 1][1]) * t;
        out.push([(x + slant * (1 - y)) * sx + gauss() * 0.004, y * sy + gauss() * 0.004]);
      }
    }
    out.push(v.at(-1));
    return out;
  });
}

// 1) letters
const r = new LetterRecognizer();
let ok = 0, top3 = 0, total = 0;
for (const [label, strokes] of Object.entries(BUILT_IN_SHAPES)) {
  for (let k = 0; k < 10; k++) {
    const res = r.recognize(wobbly(strokes));
    total++;
    if (res[0].label === label) ok++;
    if (res.some((x) => x.label === label)) top3++;
  }
}
console.log(`letters: ${ok}/${total} right first guess, ${top3}/${total} in top 3`);
assert(ok / total > 0.8, "letter accuracy too low");

// 2) a user's own example is used
const r2 = new LetterRecognizer();
const myStar = [[[0.5, 0], [0.2, 1], [1, 0.35], [0, 0.35], [0.8, 1], [0.5, 0]]];
r2.add("★", myStar);
assert.equal(r2.recognize(wobbly(myStar))[0].label, "★");

// 3) air writer turns frames into letters and a space
const w = new AirWriter();
const events = [];
let t = 0;
const step = (tip, down) => { t += 1 / 30; const e = w.feed({ t, tip, down }); if (e) events.push(e); };
const write = (strokes) => {
  for (const s of strokes) {
    for (const [x, y] of wobbly([s], 0.002)[0]) step({ x: x * 0.3, y: y * 0.3 }, true);
    for (let k = 0; k < 5; k++) step(null, false);
  }
};
const pause = (sec) => { for (let k = 0; k < sec * 30; k++) step(null, false); };
write(BUILT_IN_SHAPES.H); pause(0.8); write(BUILT_IN_SHAPES.I); pause(2.0); write(BUILT_IN_SHAPES.L);
const last = w.flush(); if (last) events.push(last);
const text = events.map((e) => (e.type === "space" ? " " : r.recognize(e.strokes)[0].label)).join("");
console.log(`air writing "HI L" read as "${text}"`);
assert.equal(text, "HI L");

// 4) pen detection: pointing hand vs open hand vs fist
const hand = (indexOut, othersOut) => {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8 }));
  lm[0] = { x: 0.5, y: 0.9 }; lm[9] = { x: 0.5, y: 0.7 };
  const finger = (pip, tip, out) => { lm[pip] = { x: 0.5, y: 0.65 }; lm[tip] = { x: 0.5, y: out ? 0.45 : 0.75 }; };
  finger(6, 8, indexOut); finger(10, 12, othersOut); finger(14, 16, othersOut); finger(18, 20, othersOut);
  lm[4] = { x: 0.3, y: 0.7 };
  return lm;
};
assert.equal(penIsDown(hand(true, false)), true);
assert.equal(penIsDown(hand(true, true)), false);
assert.equal(penIsDown(hand(false, false)), false);

// 5) lip words: simulated mouth-feature sequences for 3 words
const dims = 22;
const proto = (shape) => (len) => Array.from({ length: len }, (_, i) => {
  const p = i / (len - 1);
  return Array.from({ length: dims }, (_, k) => shape(p, k));
});
const WORDS = {
  hello: proto((p, k) => (k === 0 || k === 20 ? Math.sin(p * Math.PI * 2) ** 2 * 0.6 : k === 6 ? 0.3 * p : 0)),
  water: proto((p, k) => (k === 3 || k === 2 ? Math.sin(p * Math.PI) * 0.7 : k === 0 ? 0.4 * p * (1 - p) : 0)),
  help: proto((p, k) => (k === 0 ? (p < 0.6 ? 0.5 * Math.sin(p * Math.PI / 0.6) : 0) : k === 14 ? (p > 0.7 ? 0.8 : 0) : 0)),
};
const say = (word) => WORDS[word](12 + Math.floor(rnd() * 12)).map((f) => f.map((x) => Math.max(0, x + gauss() * 0.04)));
const taught = Object.fromEntries(Object.keys(WORDS).map((word) => [word, [say(word), say(word), say(word)]]));
let right = 0, n = 0;
for (const word of Object.keys(WORDS)) for (let k = 0; k < 20; k++) { n++; if (recognizeWord(say(word), taught).ranked[0].word === word) right++; }
console.log(`lip words (simulated): ${right}/${n} right`);
assert(right / n > 0.9);

// 6) splitting a clip into words
const still = (len) => Array.from({ length: len }, () => Array(dims).fill(0).map(() => Math.abs(gauss() * 0.005)));
const clip = [...still(15), ...say("hello"), ...still(20), ...say("water"), ...still(15)];
assert.equal(findWords(clip, 30).length, 2);
console.log("all checks passed");
