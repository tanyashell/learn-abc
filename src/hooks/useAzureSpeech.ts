import { useState, useRef, useCallback, useEffect } from 'react';
import { ttsSpeak, AZURE_ENDPOINTS } from '../config/azureAI';

export type AzureSpeechState = 'idle' | 'speaking' | 'listening' | 'error';

export const PRONUNCIATION_PASS_SCORE = 50;

export interface RecognitionResult {
  transcript: string;
  accuracyScore: number;
  noSpeech: boolean;
}

interface UseAzureSpeechReturn {
  state: AzureSpeechState;
  isSupported: boolean;
  speak: (text: string, onDone?: () => void) => void;
  stopSpeaking: () => void;
  startListening: (referenceText: string, onResult: (r: RecognitionResult) => void) => void;
  stopListening: () => void;
  reset: () => void;
}

export function useAzureSpeech(): UseAzureSpeechReturn {
  const [state,       setState]       = useState<AzureSpeechState>('idle');
  const [isSupported, setIsSupported] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef   = useRef<string | null>(null);
  const abortRef = useRef(false);

  useEffect(() => {
    if (AZURE_ENDPOINTS.tts) setIsSupported(true);
    return () => {
      abortRef.current = true;
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
      if (urlRef.current)   { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    };
  }, []);

  const cleanupAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  // ── Azure OpenAI TTS (gpt-4o-mini-tts) ──────────────────────────────────
  const speak = useCallback((text: string, onDone?: () => void) => {
    cleanupAudio();
    abortRef.current = false;
    setState('speaking');

    ttsSpeak(text)
      .then((arrayBuffer) => {
        if (abortRef.current) return;

        const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
        const url  = URL.createObjectURL(blob);
        urlRef.current = url;

        const audio = new Audio(url);
        audioRef.current = audio;

        const finish = () => {
          URL.revokeObjectURL(url);
          if (urlRef.current === url)  urlRef.current  = null;
          if (audioRef.current === audio) audioRef.current = null;
          if (!abortRef.current) { setState('idle'); onDone?.(); }
        };

        audio.onended = finish;
        audio.onerror = finish;
        audio.play().catch((e) => {
          console.error('[Azure TTS] play():', e);
          finish();
        });
      })
      .catch((e) => {
        console.error('[Azure TTS]', e);
        if (!abortRef.current) { setState('idle'); onDone?.(); }
      });
  }, [cleanupAudio]);

  const stopSpeaking = useCallback(() => {
    abortRef.current = true;
    cleanupAudio();
    setState('idle');
  }, [cleanupAudio]);

  // startListening is a no-op stub — pronunciation assessment requires the
  // Azure Cognitive Services Speech SDK which is replaced by REST-only APIs.
  const startListening = useCallback((
    _referenceText: string,
    onResult: (r: RecognitionResult) => void
  ) => {
    setState('listening');
    setTimeout(() => {
      if (!abortRef.current) setState('idle');
      onResult({ transcript: '', accuracyScore: 0, noSpeech: true });
    }, 100);
  }, []);

  const stopListening = useCallback(() => {
    setState('idle');
  }, []);

  const reset = useCallback(() => {
    abortRef.current = true;
    cleanupAudio();
    setState('idle');
    setTimeout(() => { abortRef.current = false; }, 0);
  }, [cleanupAudio]);

  return { state, isSupported, speak, stopSpeaking, startListening, stopListening, reset };
}
