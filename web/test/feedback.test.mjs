import { test } from "node:test";
import assert from "node:assert/strict";
import { tonePlan, unlock, play } from "../js/feedback.js";

test("single: one beep", () => {
  const p = tonePlan("single");
  assert.equal(p.length, 1);
  assert.equal(p[0].freq, 1800);
  assert.equal(p[0].start, 0);
  assert.equal(p[0].duration, 0.15);
});

test("double: two beeps, ordered, no overlap, 0.10 s gap", () => {
  const p = tonePlan("double");
  assert.equal(p.length, 2);
  assert.ok(p[1].start > p[0].start);
  const gap = p[1].start - (p[0].start + p[0].duration);
  assert.ok(gap >= 0.0999 && gap <= 0.1001, "gap " + gap);
  assert.equal(p[0].duration, 0.12);
  assert.equal(p[1].duration, 0.12);
  assert.equal(p[0].freq, 1800);
});

test("error: low long tone", () => {
  const p = tonePlan("error");
  assert.equal(p.length, 1);
  assert.equal(p[0].freq, 300);
  assert.equal(p[0].duration, 0.45);
});

test("ack: short tone", () => {
  const p = tonePlan("ack");
  assert.equal(p.length, 1);
  assert.equal(p[0].freq, 1200);
  assert.equal(p[0].duration, 0.1);
});

test("triple: three short low beeps, unlike the tag-type beeps", () => {
  const p = tonePlan("triple");
  assert.equal(p.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(p[i].freq, 900);
    assert.equal(p[i].duration, 0.1);
    if (i > 0) assert.ok(p[i].start >= p[i - 1].start + p[i - 1].duration + 0.05, "a clear gap");
  }
  assert.notEqual(p[0].freq, tonePlan("single")[0].freq);
  assert.notEqual(p[0].freq, tonePlan("error")[0].freq);
});

test("unknown kind gives empty plan", () => {
  assert.deepEqual(tonePlan("nope"), []);
  assert.deepEqual(tonePlan(undefined), []);
});

test("every plan entry has positive numbers", () => {
  for (const k of ["single", "double", "error", "ack"]) {
    for (const t of tonePlan(k)) {
      assert.ok(t.freq > 0 && t.duration > 0 && t.start >= 0);
    }
  }
});

test("unlock and play do not throw without AudioContext", () => {
  assert.equal(typeof globalThis.AudioContext, "undefined");
  assert.equal(unlock(), false);
  assert.equal(unlock(), false);
  for (const k of ["single", "double", "error", "ack", "bogus"]) {
    assert.doesNotThrow(() => play(k));
  }
});

// ---- Fake AudioContext tests (fresh module instance per test) ----
let seq = 0;
async function fresh() {
  return import("../js/feedback.js?fresh=" + ++seq);
}

function installFake(initialState) {
  const saved = { AudioContext: globalThis.AudioContext };
  class FakeCtx {
    constructor() {
      this.state = FakeCtx.initialState;
      this.currentTime = 0;
      this.destination = {};
      this.resumeCalls = 0;
      this.oscs = [];
      FakeCtx.instances.push(this);
    }
    resume() { this.resumeCalls++; return Promise.resolve(); }
    createGain() {
      const p = { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 };
      return { gain: p, connect() {} };
    }
    createOscillator() {
      const o = { frequency: { value: 0 }, started: null, stopped: null, connect() {},
        start(t) { o.started = t; }, stop(t) { o.stopped = t; } };
      this.oscs.push(o);
      return o;
    }
  }
  FakeCtx.initialState = initialState;
  FakeCtx.instances = [];
  globalThis.AudioContext = FakeCtx;
  return { FakeCtx, restore() { if (saved.AudioContext === undefined) delete globalThis.AudioContext; else globalThis.AudioContext = saved.AudioContext; } };
}

test("unlock resumes a suspended context", async () => {
  const f = installFake("suspended");
  try {
    const m = await fresh();
    assert.equal(m.unlock(), true);
    assert.equal(f.FakeCtx.instances[0].resumeCalls, 1);
  } finally { f.restore(); }
});

test("unlock resumes an interrupted context", async () => {
  const f = installFake("interrupted");
  try {
    const m = await fresh();
    m.unlock();
    assert.equal(f.FakeCtx.instances[0].resumeCalls, 1);
  } finally { f.restore(); }
});

test("unlock does not resume a running context", async () => {
  const f = installFake("running");
  try {
    const m = await fresh();
    m.unlock();
    m.unlock();
    assert.equal(f.FakeCtx.instances.length, 1);
    assert.equal(f.FakeCtx.instances[0].resumeCalls, 0);
  } finally { f.restore(); }
});

test("unlock recreates a closed context", async () => {
  const f = installFake("running");
  try {
    const m = await fresh();
    m.unlock();
    f.FakeCtx.instances[0].state = "closed";
    m.unlock();
    assert.equal(f.FakeCtx.instances.length, 2);
  } finally { f.restore(); }
});

test("play schedules oscillators with start < stop when running", async () => {
  const f = installFake("running");
  try {
    const m = await fresh();
    m.unlock();
    const ctx = f.FakeCtx.instances[0];
    const expected = { single: 1, double: 2, error: 1, ack: 1 };
    for (const k of Object.keys(expected)) {
      ctx.oscs.length = 0;
      m.play(k);
      assert.equal(ctx.oscs.length, expected[k], k);
      for (const o of ctx.oscs) assert.ok(o.started !== null && o.stopped > o.started, k);
    }
  } finally { f.restore(); }
});

test("play schedules nothing while the context is not running", async () => {
  const f = installFake("suspended");
  try {
    const m = await fresh();
    m.unlock();
    m.play("single");
    m.play("double");
    assert.equal(f.FakeCtx.instances[0].oscs.length, 0);
  } finally { f.restore(); }
});

test("audioState reports 'chưa bật' before unlock, then ctx.state", async () => {
  const f = installFake("suspended");
  try {
    const m = await fresh();
    assert.equal(m.audioState(), "chưa bật");
    m.unlock();
    assert.equal(m.audioState(), "suspended");
  } finally { f.restore(); }
});

test("unlock sets audioSession.type to playback once when available", async () => {
  const f = installFake("running");
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const nav = { audioSession: { type: "auto" } };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true, writable: true });
  try {
    const m = await fresh();
    m.unlock();
    assert.equal(nav.audioSession.type, "playback");
  } finally {
    f.restore();
    if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator;
  }
});
