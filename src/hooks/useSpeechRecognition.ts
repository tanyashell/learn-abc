import { useState, useEffect, useRef, useCallback } from 'react';
import { Platform } from 'react-native';

export type SpeechState = 'idle' | 'listening' | 'error';

export interface SpeechResult {
  transcript: string;
  noSpeech:   boolean;
}

interface UseSpeechRecognitionReturn {
  state:             SpeechState;
  interimTranscript: string;
  isSupported:       boolean;
  startListening:    (onResult: (r: SpeechResult) => void) => void;
  stopListening:     () => void;
  reset:             () => void;
}

const TAG = '[SpeechRecognition]';

export function useSpeechRecognition(): UseSpeechRecognitionReturn {
  const [state,             setState]             = useState<SpeechState>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [isSupported,       setIsSupported]       = useState(false);

  const recognitionRef = useRef<any>(null);
  const callbackRef    = useRef<((r: SpeechResult) => void) | null>(null);
  const activeRef      = useRef(false);
  const watchdogRef    = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fireCallback = useCallback((r: SpeechResult) => {
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
    const cb = callbackRef.current;
    callbackRef.current = null;
    activeRef.current   = false;
    setState('idle');
    setInterimTranscript('');
    if (cb) {
      console.log(TAG, 'fireCallback →', r);
      cb(r);
    } else {
      console.warn(TAG, 'fireCallback: no callback registered, result lost:', r);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      console.warn(TAG, 'SpeechRecognition not available in this browser');
      return;
    }
    console.log(TAG, 'SpeechRecognition supported ✓');
    setIsSupported(true);

    const r = new SR();
    r.lang            = 'ru-RU';
    r.continuous      = false;
    r.interimResults  = true;
    r.maxAlternatives = 1;

    r.onstart = () => {
      console.log(TAG, 'onstart — mic is open, waiting for speech');
    };

    r.onspeechstart = () => {
      console.log(TAG, 'onspeechstart — speech detected!');
    };

    r.onspeechend = () => {
      console.log(TAG, 'onspeechend — speech stopped, processing...');
    };

    r.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0].transcript;
        const conf = event.results[i][0].confidence?.toFixed(2) ?? '?';
        if (event.results[i].isFinal) {
          console.log(TAG, `onresult FINAL: "${text}" (confidence ${conf})`);
          setInterimTranscript('');
          const clean = text.trim().toLowerCase();
          fireCallback({ transcript: clean, noSpeech: !clean });
          return;
        }
        console.log(TAG, `onresult interim: "${text}"`);
        interim += text;
      }
      setInterimTranscript(interim.trim().toLowerCase());
    };

    r.onerror = (event: any) => {
      console.warn(TAG, 'onerror:', event.error, event.message ?? '');
      if (event.error === 'no-speech') {
        fireCallback({ transcript: '', noSpeech: true });
      } else if (event.error === 'aborted') {
        // Our own cleanup abort — callback was already nulled before the abort,
        // so this is a deliberate no-op.
        console.log(TAG, 'onerror:aborted — cleanup abort, ignoring (callback:', !!callbackRef.current, ')');
      } else {
        fireCallback({ transcript: '', noSpeech: true });
      }
    };

    r.onend = () => {
      console.log(TAG, 'onend — recognition session closed', { activeRef: activeRef.current, hasCallback: !!callbackRef.current });
      // If we still have a pending callback (no result or error fired), treat as no-speech
      if (callbackRef.current) {
        console.warn(TAG, 'onend without result — treating as no-speech');
        fireCallback({ transcript: '', noSpeech: true });
      }
    };

    recognitionRef.current = r;
  }, [fireCallback]);

  const startListening = useCallback((onResult: (r: SpeechResult) => void) => {
    const r = recognitionRef.current;
    if (!r) {
      console.error(TAG, 'startListening called but recognition not initialised');
      onResult({ transcript: '', noSpeech: true });
      return;
    }

    // ── KEY FIX ──────────────────────────────────────────────────────────────
    // Null the callback BEFORE calling abort.  The abort fires onerror:aborted
    // asynchronously.  If the callback were already set, that handler would
    // clear it — swallowing the real result.  By nulling first, the abort
    // event is harmless; we re-set the callback inside the setTimeout below,
    // only after abort's events have had time to settle.
    callbackRef.current = null;
    activeRef.current   = false;
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
    try { r.abort(); } catch {}
    console.log(TAG, 'startListening — aborting previous session, will start after 150ms');

    setTimeout(() => {
      // Now it is safe to attach the callback; abort events are done.
      callbackRef.current = onResult;
      activeRef.current   = true;
      setState('listening');
      setInterimTranscript('');
      console.log(TAG, 'startListening — calling r.start()');

      watchdogRef.current = setTimeout(() => {
        console.warn(TAG, 'WATCHDOG fired — recognition took >12s, treating as no-speech');
        fireCallback({ transcript: '', noSpeech: true });
      }, 12_000);

      try {
        r.start();
        console.log(TAG, 'r.start() called OK');
      } catch (e: any) {
        console.error(TAG, 'r.start() threw:', e.message);
        fireCallback({ transcript: '', noSpeech: true });
      }
    }, 150); // 150ms: enough for abort's async events to complete
  }, [fireCallback]);

  const stopListening = useCallback(() => {
    console.log(TAG, 'stopListening');
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
    callbackRef.current = null;
    activeRef.current   = false;
    try { recognitionRef.current?.abort(); } catch {}
    setState('idle');
    setInterimTranscript('');
  }, []);

  const reset = useCallback(() => {
    console.log(TAG, 'reset');
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
    callbackRef.current = null;
    activeRef.current   = false;
    try { recognitionRef.current?.abort(); } catch {}
    setState('idle');
    setInterimTranscript('');
  }, []);

  return { state, interimTranscript, isSupported, startListening, stopListening, reset };
}
