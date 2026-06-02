import { useState, useRef, useEffect, useCallback } from 'react';
import { whisperTranscribe } from '../config/azureAI';

// 3 requests/minute → 1 per 20s. We use 21s for a small buffer.
// Module-level so the timer persists across re-renders / re-mounts.
let lastRequestAt = 0;
const MIN_INTERVAL_MS = 21_000;

// ── Hallucination filter ────────────────────────────────────────────────────
// Whisper commonly hallucinates Russian subtitle/credit boilerplate when it
// receives silence or background noise.  Reject anything that looks like it.
const HALLUCINATION_KEYWORDS = [
  'субтитр', 'редактор', 'корректор', 'перевод', 'переводчик',
  'продолжение следует', 'спасибо за просмотр', 'copyright',
  'дубляж', 'озвучивание', 'звукорежиссёр', 'режиссёр',
  'семкин', 'егорова',   // the specific names seen in the reported bug
];

function isHallucination(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return true;
  // Our valid answers are at most 5–6 chars (жаба, мама, папа, etc.)
  // Anything beyond ~20 chars is certainly not a letter or syllable.
  if (t.length > 20) return true;
  // More than 2 words → not a single letter/syllable/word answer
  if (t.split(/\s+/).length > 2) return true;
  // Known hallucination keywords
  if (HALLUCINATION_KEYWORDS.some(k => t.includes(k))) return true;
  return false;
}

const MAX_RECORD_SECONDS = 5;

export type WhisperState = 'idle' | 'listening' | 'processing' | 'rate-limited' | 'error';

export interface WhisperResult {
  transcript: string;
  noSpeech:   boolean;
}

interface UseWhisperRecognitionReturn {
  state:        WhisperState;
  countdown:    number;
  maxCountdown: number;
  isSupported:  boolean;
  /** hint = the letter/syllable/word the child is expected to say.
   *  Passed to Whisper as context so short sounds are transcribed correctly. */
  startListening: (onResult: (r: WhisperResult) => void, hint?: string) => void;
  stopListening:  () => void;
  reset:          () => void;
}

export function useWhisperRecognition(): UseWhisperRecognitionReturn {
  const [state,        setState]        = useState<WhisperState>('idle');
  const [countdown,    setCountdown]    = useState(0);
  const [maxCountdown, setMaxCountdown] = useState(0);
  const [isSupported,  setIsSupported]  = useState(false);

  const mrRef        = useRef<MediaRecorder   | null>(null);
  const streamRef    = useRef<MediaStream     | null>(null);
  const chunksRef    = useRef<Blob[]>([]);
  const autoStopRef  = useRef<ReturnType<typeof setTimeout>  | null>(null);
  const cdTickRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortRef     = useRef(false);
  // Pending request to retry after rate-limit
  const pendingRef   = useRef<{ blob: Blob; cb: (r: WhisperResult) => void; hint?: string } | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) setIsSupported(true);
    return () => { abortRef.current = true; clearAll(); };
  }, []);

  const clearAll = () => {
    if (autoStopRef.current) { clearTimeout(autoStopRef.current);  autoStopRef.current = null; }
    if (cdTickRef.current)   { clearInterval(cdTickRef.current);   cdTickRef.current   = null; }
  };

  const abortRecorder = () => {
    const mr = mrRef.current;
    if (mr) {
      mr.ondataavailable = null;
      mr.onstop = null;
      if (mr.state !== 'inactive') { try { mr.stop(); } catch {} }
      mrRef.current = null;
    }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  };

  // ── Start a countdown then run onComplete ────────────────────────────────────
  const startCountdown = useCallback((seconds: number, onComplete: () => void) => {
    if (cdTickRef.current) clearInterval(cdTickRef.current);
    setState('rate-limited');
    setCountdown(seconds);
    setMaxCountdown(seconds);

    let rem = seconds;
    cdTickRef.current = setInterval(() => {
      rem -= 1;
      setCountdown(rem);
      if (rem <= 0) {
        clearInterval(cdTickRef.current!);
        cdTickRef.current = null;
        if (!abortRef.current) onComplete();
      }
    }, 1000);
  }, []);

  // ── Send blob to Whisper (with proactive + reactive rate-limit handling) ──────
  const sendToWhisper = useCallback((blob: Blob, cb: (r: WhisperResult) => void, hint?: string) => {
    if (abortRef.current) return;

    const sinceLastMs = Date.now() - lastRequestAt;
    const waitMs      = lastRequestAt > 0 ? Math.max(0, MIN_INTERVAL_MS - sinceLastMs) : 0;

    if (waitMs > 0) {
      pendingRef.current = { blob, cb, hint };
      startCountdown(Math.ceil(waitMs / 1000), () => {
        const p = pendingRef.current;
        pendingRef.current = null;
        if (p && !abortRef.current) sendToWhisper(p.blob, p.cb, p.hint);
      });
      return;
    }

    setState('processing');
    lastRequestAt = Date.now();

    // Build a context-aware prompt so Whisper accurately transcribes short sounds.
    // Telling it exactly what to expect is the key fix for single letters/syllables.
    const prompt = hint
      ? `Ребёнок произносит по-русски: "${hint}". Запиши точно.`
      : 'Одна буква или слог русского языка: а, б, в, г, д, ба, ва, га, да, жа, мама, папа, жаба';

    whisperTranscribe(blob, { language: 'ru', prompt })
      .then((text) => {
        if (abortRef.current) return;
        setState('idle');
        const clean = text.trim().toLowerCase();
        if (isHallucination(clean)) {
          console.warn('[Whisper] hallucination rejected:', clean);
          cb({ transcript: '', noSpeech: true });
        } else {
          cb({ transcript: clean, noSpeech: false });
        }
      })
      .catch((e: any) => {
        if (abortRef.current) return;
        console.error('[Whisper]', e.message);

        // Reactive 429 handling — parse "retry after X seconds" from the message
        if (e.message?.includes('429') || e.message?.toLowerCase().includes('ratelimit')) {
          const match = e.message.match(/retry after (\d+) seconds/i);
          const waitSec = match ? parseInt(match[1], 10) + 3 : 25; // +3s safety buffer
          lastRequestAt = Date.now(); // reset so proactive throttle also waits
          pendingRef.current = { blob, cb, hint };
          startCountdown(waitSec, () => {
            const p = pendingRef.current;
            pendingRef.current = null;
            if (p && !abortRef.current) sendToWhisper(p.blob, p.cb, p.hint);
          });
          return;
        }

        setState('error');
        cb({ transcript: '', noSpeech: true });
      });
  }, [startCountdown]);

  // ── Start microphone recording ───────────────────────────────────────────────
  const startListening = useCallback((onResult: (r: WhisperResult) => void, hint?: string) => {
    abortRef.current = false;
    clearAll();
    abortRecorder();
    chunksRef.current = [];
    setState('listening');

    navigator.mediaDevices.getUserMedia({ audio: true })
      .then((stream) => {
        if (abortRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;

        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus' : 'audio/webm';
        const mr = new MediaRecorder(stream, { mimeType: mime });
        mrRef.current = mr;
        chunksRef.current = [];

        mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
        mr.onstop = () => {
          streamRef.current?.getTracks().forEach(t => t.stop());
          streamRef.current = null;
          if (abortRef.current) return;
          const blob = new Blob(chunksRef.current, { type: mime });
          sendToWhisper(blob, onResult, hint);
        };

        mr.start(100);

        // Auto-stop after MAX_RECORD_SECONDS
        autoStopRef.current = setTimeout(() => {
          if (mr.state === 'recording') mr.stop();
        }, MAX_RECORD_SECONDS * 1_000);
      })
      .catch((e) => {
        console.error('[Mic]', e);
        setState('error');
        onResult({ transcript: '', noSpeech: true });
      });
  }, [sendToWhisper]);

  const stopListening = useCallback(() => {
    clearAll();
    abortRecorder();
    setState('idle');
  }, []);

  const reset = useCallback(() => {
    abortRef.current = true;
    clearAll();
    abortRecorder();
    pendingRef.current = null;
    setState('idle');
    setCountdown(0);
    setMaxCountdown(0);
    setTimeout(() => { abortRef.current = false; }, 0);
  }, []);

  return { state, countdown, maxCountdown, isSupported, startListening, stopListening, reset };
}
