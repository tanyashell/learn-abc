import { useState, useCallback } from 'react';

// Chrome Web Speech API replaced by Azure gpt-audio (useWhisperRecognition).
// This hook is kept for interface compatibility but reports isSupported: false
// so callers fall through to the Azure path.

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

export function useSpeechRecognition(): UseSpeechRecognitionReturn {
  const [state] = useState<SpeechState>('idle');

  const startListening = useCallback((onResult: (r: SpeechResult) => void) => {
    onResult({ transcript: '', noSpeech: true });
  }, []);

  const stopListening = useCallback(() => {}, []);
  const reset         = useCallback(() => {}, []);

  return {
    state,
    interimTranscript: '',
    isSupported: false,
    startListening,
    stopListening,
    reset,
  };
}
