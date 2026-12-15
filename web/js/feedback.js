// Audio feedback with Web Audio oscillators (no audio files).

const PLANS = {
  single: [{ freq: 1800, start: 0, duration: 0.15 }],
  double: [
    { freq: 1800, start: 0, duration: 0.12 },
    { freq: 1800, start: 0.22, duration: 0.12 },
  ],
  // "Không dán tem": three short low beeps, unlike the one / two high beeps of the tag types.
  triple: [
    { freq: 900, start: 0, duration: 0.1 },
    { freq: 900, start: 0.18, duration: 0.1 },
    { freq: 900, start: 0.36, duration: 0.1 },
  ],
  error: [{ freq: 300, start: 0, duration: 0.45 }],
  ack: [{ freq: 1200, start: 0, duration: 0.1 }],
};

export function tonePlan(kind) {
  const plan = Object.prototype.hasOwnProperty.call(PLANS, kind) ? PLANS[kind] : null;
  return plan ? plan.map((t) => ({ freq: t.freq, start: t.start, duration: t.duration })) : [];
}

let ctx = null;
let sessionSet = false;

// Must be called from a user gesture on iOS. Safe to call repeatedly.
export function unlock() {
  try {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (ctx && ctx.state === "closed") ctx = null;
    if (!ctx) {
      if (!Ctor) return false;
      ctx = new Ctor();
    }
    if (!sessionSet) {
      sessionSet = true;
      try {
        if (typeof navigator !== "undefined" && navigator.audioSession) {
          navigator.audioSession.type = "playback";
        }
      } catch (e) { /* optional API */ }
    }
    // Covers "suspended" and WebKit's "interrupted".
    if (ctx.state !== "running" && typeof ctx.resume === "function") {
      const p = ctx.resume();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function audioState() {
  return ctx ? String(ctx.state) : "chưa bật";
}

export function play(kind) {
  // Skip while not running so that beeps do not burst out later.
  if (!ctx || ctx.state !== "running") return;
  try {
    const t0 = ctx.currentTime + 0.01;
    for (const tone of tonePlan(kind)) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const s = t0 + tone.start;
      const e = s + tone.duration;
      const ramp = Math.min(0.01, tone.duration / 4);
      osc.type = "sine";
      osc.frequency.value = tone.freq;
      gain.gain.setValueAtTime(0, s);
      gain.gain.linearRampToValueAtTime(0.4, s + ramp);
      gain.gain.setValueAtTime(0.4, e - ramp);
      gain.gain.linearRampToValueAtTime(0, e);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(s);
      osc.stop(e + 0.02);
    }
  } catch (err) {
    // Audio is best effort; never throw from feedback.
  }
}
