import { useState, useRef, useCallback, useEffect } from 'react';
import * as ExpoSpeech from 'expo-speech';
import {
  SpeechConfig,
  SpeechSynthesizer,
  SpeechRecognizer,
  AudioConfig,
  PronunciationAssessmentConfig,
  PronunciationAssessmentResult,
  PronunciationAssessmentGradingSystem,
  PronunciationAssessmentGranularity,
  ResultReason,
} from 'microsoft-cognitiveservices-speech-sdk';
import { AZURE_SPEECH } from '../config/azureAI';

// Fallback: browser TTS via expo-speech (always works, less natural voice)
function speakFallback(text: string, onDone?: () => void) {
  ExpoSpeech.stop();
  const estimatedMs = Math.max(1500, text.length * 140);
  let fired = false;
  const fire = () => { if (!fired) { fired = true; onDone?.(); } };
  const timer = setTimeout(fire, estimatedMs);
  ExpoSpeech.speak(text, {
    language: 'ru-RU',
    rate: 0.75,
    onDone:  () => { clearTimeout(timer); fire(); },
    onError: () => { clearTimeout(timer); fire(); },
  });
}

export type AzureSpeechState = 'idle' | 'speaking' | 'listening' | 'error';

export const PRONUNCIATION_PASS_SCORE = 50;

export interface RecognitionResult {
  transcript: string;
  accuracyScore: number;  // 0–100
  noSpeech: boolean;
}

interface UseAzureSpeechReturn {
  state: AzureSpeechState;
  isSupported: boolean;
  speak: (text: string, onDone?: () => void) => void;
  stopSpeaking: () => void;
  /** Starts recognition; fires onResult exactly once when done. */
  startListening: (referenceText: string, onResult: (r: RecognitionResult) => void) => void;
  stopListening: () => void;
  reset: () => void;
}

export function useAzureSpeech(): UseAzureSpeechReturn {
  const [state, setState]       = useState<AzureSpeechState>('idle');
  const [isSupported, setIsSupported] = useState(false);

  const synthRef      = useRef<SpeechSynthesizer | null>(null);
  const recognizerRef = useRef<SpeechRecognizer | null>(null);
  const abortRef      = useRef(false);

  useEffect(() => {
    if (AZURE_SPEECH.key && AZURE_SPEECH.region) setIsSupported(true);
    return () => {
      abortRef.current = true;
      synthRef.current?.close();
      recognizerRef.current?.close();
    };
  }, []);

  // ── Neural TTS (Azure SvetlanaNeural, with fallback to expo-speech) ─────────
  const speak = useCallback((text: string, onDone?: () => void) => {
    synthRef.current?.close();
    synthRef.current = null;

    // No credentials → go straight to browser TTS
    if (!AZURE_SPEECH.key || !AZURE_SPEECH.region) {
      speakFallback(text, onDone);
      return;
    }

    let called = false;
    const finish = (ok: boolean) => {
      if (called) return;
      called = true;
      clearTimeout(fallbackTimer);
      if (synthRef.current === synth) synthRef.current = null;
      try { synth.close(); } catch {}
      if (!abortRef.current) setState('idle');
      onDone?.();
    };

    // Hard timeout: if Azure TTS doesn't respond, fall through
    const timeoutMs = Math.max(4000, text.length * 200);
    const fallbackTimer = setTimeout(() => {
      console.warn('[Azure TTS] timeout — using browser TTS fallback');
      finish(false);
    }, timeoutMs);

    const cfg = SpeechConfig.fromSubscription(AZURE_SPEECH.key, AZURE_SPEECH.region);
    cfg.speechSynthesisVoiceName = 'ru-RU-SvetlanaNeural';

    // fromDefaultSpeakerOutput() is the correct browser audio config
    const audioConfig = AudioConfig.fromDefaultSpeakerOutput();
    const synth = new SpeechSynthesizer(cfg, audioConfig);
    synthRef.current = synth;
    setState('speaking');

    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU">
  <voice name="ru-RU-SvetlanaNeural">
    <prosody rate="slow" pitch="+5%">${escapeXml(text)}</prosody>
  </voice>
</speak>`;

    try {
      synth.speakSsmlAsync(ssml, () => finish(true), (err) => {
        console.error('[Azure TTS]', err);
        finish(false);
      });
    } catch (e) {
      console.error('[Azure TTS crash]', e);
      finish(false);
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    try { synthRef.current?.close(); } catch {}
    synthRef.current = null;
    ExpoSpeech.stop(); // also cancel any fallback TTS
    setState('idle');
  }, []);

  // ── Speech recognition + Pronunciation Assessment ──────────────────────────
  const startListening = useCallback((
    referenceText: string,
    onResult: (r: RecognitionResult) => void
  ) => {
    recognizerRef.current?.close();
    recognizerRef.current = null;
    abortRef.current = false;
    setState('listening');

    const speechCfg = SpeechConfig.fromSubscription(AZURE_SPEECH.key, AZURE_SPEECH.region);
    speechCfg.speechRecognitionLanguage = 'ru-RU';

    const audioCfg = AudioConfig.fromDefaultMicrophoneInput();

    const pronCfg = new PronunciationAssessmentConfig(
      referenceText,
      PronunciationAssessmentGradingSystem.HundredMark,
      PronunciationAssessmentGranularity.Phoneme,
      true
    );

    const recognizer = new SpeechRecognizer(speechCfg, audioCfg);
    pronCfg.applyTo(recognizer);
    recognizerRef.current = recognizer;

    recognizer.recognizeOnceAsync(
      (result) => {
        recognizer.close();
        if (recognizerRef.current === recognizer) recognizerRef.current = null;
        if (abortRef.current) return;

        setState('idle');

        if (result.reason === ResultReason.RecognizedSpeech && result.text?.trim()) {
          const pron = PronunciationAssessmentResult.fromResult(result);
          onResult({
            transcript:   result.text.trim().toLowerCase(),
            accuracyScore: Math.round(pron.accuracyScore ?? 0),
            noSpeech:     false,
          });
        } else {
          onResult({ transcript: '', accuracyScore: 0, noSpeech: true });
        }
      },
      (err) => {
        recognizer.close();
        if (recognizerRef.current === recognizer) recognizerRef.current = null;
        if (abortRef.current) return;
        console.error('[Azure STT]', err);
        setState('error');
        onResult({ transcript: '', accuracyScore: 0, noSpeech: true });
      }
    );
  }, []);

  const stopListening = useCallback(() => {
    abortRef.current = true;
    recognizerRef.current?.close();
    recognizerRef.current = null;
    setState('idle');
  }, []);

  const reset = useCallback(() => {
    abortRef.current = true;
    synthRef.current?.close();    synthRef.current    = null;
    recognizerRef.current?.close(); recognizerRef.current = null;
    setState('idle');
    setTimeout(() => { abortRef.current = false; }, 0);
  }, []);

  return { state, isSupported, speak, stopSpeaking, startListening, stopListening, reset };
}

function escapeXml(s: string) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
