import { useState, useRef, useEffect, useCallback } from 'react';
import { whisperTranscribe } from '../config/azureAI';

// ── Hallucination filter ───────────────────────────────────────────────────
const HALLUCINATION_KEYWORDS = [
  'субтитр', 'редактор', 'корректор', 'перевод', 'переводчик',
  'продолжение следует', 'спасибо за просмотр', 'copyright',
  'дубляж', 'озвучивание', 'звукорежиссёр', 'режиссёр',
  'семкин', 'егорова',
];

function isHallucination(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return true;
  if (t.length > 20) return true;
  if (t.split(/\s+/).length > 2) return true;
  if (HALLUCINATION_KEYWORDS.some(k => t.includes(k))) return true;
  return false;
}

// VAD settings
const SPEECH_THRESHOLD   = 18;   // 0-100 level to count as speech
const SILENCE_AFTER_MS   = 800;  // ms of silence after speech → stop
const MAX_RECORD_SECONDS = 6;    // hard cap if VAD never triggers

export type WhisperState = 'idle' | 'listening' | 'processing' | 'error';

export interface WhisperResult {
  transcript: string;
  noSpeech:   boolean;
}

interface UseWhisperRecognitionReturn {
  state:        WhisperState;
  micLevel:     number;
  countdown:    number;
  maxCountdown: number;
  isSupported:  boolean;
  startListening: (onResult: (r: WhisperResult) => void, hint?: string) => void;
  stopListening:  () => void;
  reset:          () => void;
}

export function useWhisperRecognition(): UseWhisperRecognitionReturn {
  const [state,       setState]       = useState<WhisperState>('idle');
  const [micLevel,    setMicLevel]    = useState(0);
  const [isSupported, setIsSupported] = useState(false);

  const mrRef       = useRef<MediaRecorder | null>(null);
  const streamRef   = useRef<MediaStream  | null>(null);
  const chunksRef   = useRef<Blob[]>([]);
  const autoStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef      = useRef<number | null>(null);
  const abortRef    = useRef(false);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) setIsSupported(true);
    return () => { abortRef.current = true; cleanup(); };
  }, []);

  const cleanup = () => {
    if (autoStopRef.current) { clearTimeout(autoStopRef.current); autoStopRef.current = null; }
    if (rafRef.current)      { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    audioCtxRef.current?.close(); audioCtxRef.current = null;
    setMicLevel(0);
    const mr = mrRef.current;
    if (mr) {
      mr.ondataavailable = null; mr.onstop = null;
      if (mr.state !== 'inactive') { try { mr.stop(); } catch {} }
      mrRef.current = null;
    }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  };

  // ── Send WAV to Azure gpt-audio ────────────────────────────────────────────
  const sendToAudio = useCallback((blob: Blob, cb: (r: WhisperResult) => void, hint?: string) => {
    if (abortRef.current) return;
    setState('processing');

    // Passing accepted letters as a prompt gives Whisper prior context so it
    // transcribes short sounds correctly — it does NOT force the answer.
    const prompt = hint
      ? `Русский алфавит. ${hint}.`
      : 'а, б, в, г, д, е, ж, з, и, к, л, м, н, о, п, р, с, т, у, ф, х, ц, ч, ш, щ, э, ю, я';

    whisperTranscribe(blob, { language: 'ru', prompt })
      .then((text) => {
        if (abortRef.current) return;
        setState('idle');
        const clean = text.trim().toLowerCase();
        if (isHallucination(clean)) {
          console.warn('[STT] hallucination rejected:', clean);
          cb({ transcript: '', noSpeech: true });
        } else {
          cb({ transcript: clean, noSpeech: false });
        }
      })
      .catch((e: any) => {
        if (abortRef.current) return;
        console.error('[STT]', e.message);
        setState('error');
        cb({ transcript: '', noSpeech: true });
      });
  }, []);

  // ── Start microphone recording with inline VAD ─────────────────────────────
  const startListening = useCallback((onResult: (r: WhisperResult) => void, hint?: string) => {
    abortRef.current = false;
    cleanup();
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

        mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
        mr.onstop = () => {
          // Stop level meter and mic track
          if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
          audioCtxRef.current?.close(); audioCtxRef.current = null;
          setMicLevel(0);
          streamRef.current?.getTracks().forEach(t => t.stop());
          streamRef.current = null;
          if (autoStopRef.current) { clearTimeout(autoStopRef.current); autoStopRef.current = null; }
          if (abortRef.current) return;
          sendToAudio(new Blob(chunksRef.current, { type: mime }), onResult, hint);
        };

        mr.start(100);

        // Hard cap
        autoStopRef.current = setTimeout(() => {
          if (mr.state === 'recording') mr.stop();
        }, MAX_RECORD_SECONDS * 1000);

        // ── VAD + level meter (shares the already-open stream) ──────────────
        try {
          const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
          audioCtxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.8;
          ctx.createMediaStreamSource(stream).connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          let speechDetected = false;
          let lastSpeechAt   = 0;

          const tick = () => {
            if (abortRef.current || mr.state !== 'recording') return;
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((s, v) => s + v, 0) / data.length;
            const lvl = Math.min(100, Math.round(avg * 2.5));
            setMicLevel(lvl);

            if (lvl >= SPEECH_THRESHOLD) {
              speechDetected = true;
              lastSpeechAt   = Date.now();
            } else if (speechDetected && Date.now() - lastSpeechAt > SILENCE_AFTER_MS) {
              // Silence after speech — stop immediately
              if (mr.state === 'recording') mr.stop();
              return;
            }

            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        } catch (e) {
          console.warn('[VAD]', e);
        }
      })
      .catch((e) => {
        console.error('[Mic]', e);
        setState('error');
        onResult({ transcript: '', noSpeech: true });
      });
  }, [sendToAudio]);

  const stopListening = useCallback(() => { cleanup(); setState('idle'); }, []);
  const reset         = useCallback(() => {
    abortRef.current = true;
    cleanup();
    setState('idle');
    setTimeout(() => { abortRef.current = false; }, 0);
  }, []);

  return { state, micLevel, countdown: 0, maxCountdown: 0, isSupported, startListening, stopListening, reset };
}
