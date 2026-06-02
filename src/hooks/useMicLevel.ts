import { useState, useRef, useCallback } from 'react';

/**
 * Measures real-time microphone input level (0–100) using AudioContext.
 * Runs in parallel with Web Speech API — both can share the mic in Chrome.
 * Use this to confirm the microphone is actually capturing audio.
 */
export function useMicLevel() {
  const [level, setLevel] = useState(0);
  const ctxRef    = useRef<AudioContext | null>(null);
  const animRef   = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      streamRef.current = stream;

      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      ctxRef.current = ctx;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      ctx.createMediaStreamSource(stream).connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((s, v) => s + v, 0) / data.length;
        setLevel(Math.min(100, Math.round(avg * 2.5)));
        animRef.current = requestAnimationFrame(tick);
      };
      animRef.current = requestAnimationFrame(tick);
    } catch (e) {
      console.warn('[useMicLevel] could not open mic for level meter:', e);
    }
  }, []);

  const stop = useCallback(() => {
    if (animRef.current) { cancelAnimationFrame(animRef.current); animRef.current = null; }
    ctxRef.current?.close();
    ctxRef.current = null;
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setLevel(0);
  }, []);

  return { level, start, stop };
}
