/** Synthesised gong sounds via Web Audio API — no audio files required. */

function gong(freqs: number[], volume: number, decaySec: number) {
  try {
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.connect(ctx.destination);
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 0.008);
    master.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + decaySec);

    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      osc.connect(master);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + decaySec);
    });

    setTimeout(() => ctx.close(), decaySec * 1000 + 100);
  } catch {}
}

/** Two ascending bright notes — reward chime for correct answer. */
export function playCorrectGong() {
  // G5 + B5 struck together (major third = happy), then a C6 shimmer 150ms later
  gong([784, 988], 0.55, 1.4);
  setTimeout(() => gong([1047, 1319], 0.3, 1.0), 150);
}

/** Single low warm note — gentle signal for wrong answer. */
export function playWrongGong() {
  gong([220, 277], 0.45, 0.9); // A3 + C#4 — dark but not harsh
}
