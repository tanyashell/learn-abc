import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, SafeAreaView, Animated,
} from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import lessonsData from '../data/lessons.json';
import { checkAnswerWithAI } from '../utils/lessonHelpers';
import { playCorrectGong, playWrongGong } from '../utils/sounds';
import { useAzureSpeech }    from '../hooks/useAzureSpeech';
import { useWhisperRecognition, WhisperResult } from '../hooks/useWhisperRecognition';
import { RootStackParamList } from '../../App';

type LessonRouteProp = RouteProp<RootStackParamList, 'Lesson'>;
type LessonNavProp   = NativeStackNavigationProp<RootStackParamList, 'Lesson'>;

type Phase = 'presenting' | 'speaking' | 'listening' | 'checking' | 'correct' | 'retrying';

const STATUS: Record<Phase, string> = {
  presenting: '👀 Смотри...',
  speaking:   '👂 Слушай!',
  listening:  '🎙 Говори!',
  checking:   '🤖 Проверяю...',
  correct:    '✅ Молодец!',
  retrying:   '🔄 Попробуй ещё раз!',
};

export default function LessonScreen() {
  const navigation = useNavigation<LessonNavProp>();
  const route      = useRoute<LessonRouteProp>();
  const { lessonId } = route.params;
  const lesson = lessonsData.lessons.find((l) => l.id === lessonId)!;

  const [stepIndex,   setStepIndex]   = useState(0);
  const [phase,       setPhase]       = useState<Phase>('presenting');
  const [lastHeard,   setLastHeard]   = useState('');
  const [noSpeechMsg, setNoSpeechMsg] = useState('');   // shown when STT returns nothing
  const [wrongCount,  setWrongCount]  = useState(0);
  const [started,     setStarted]     = useState(false);

  const step = lesson.steps[stepIndex];

  const sessionRef  = useRef(0);
  const stepRef     = useRef(step);
  const wrongRef    = useRef(wrongCount);
  const stepIdxRef  = useRef(stepIndex);
  useEffect(() => { stepRef.current    = step;       }, [step]);
  useEffect(() => { wrongRef.current   = wrongCount;  }, [wrongCount]);
  useEffect(() => { stepIdxRef.current = stepIndex;   }, [stepIndex]);

  // Azure Speech — TTS only (SvetlanaNeural)
  const { speak, stopSpeaking } = useAzureSpeech();

  // Whisper — STT, much better than Web Speech API for single letters / syllables.
  // Passes the expected sound as a prompt hint for accuracy on short audio.
  const {
    state: whisperState, micLevel,
    isSupported, startListening, stopListening, reset: resetSTT,
  } = useWhisperRecognition();

  // ── Animations ─────────────────────────────────────────────────────────────
  const pulseAnim   = useRef(new Animated.Value(1)).current;
  const micPulse    = useRef(new Animated.Value(1)).current;
  const correctAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (phase === 'speaking') {
      Animated.loop(Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.05, duration: 400, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 1,    duration: 400, useNativeDriver: false }),
      ])).start();
    } else {
      pulseAnim.stopAnimation();
      Animated.timing(pulseAnim, { toValue: 1, duration: 150, useNativeDriver: false }).start();
    }
  }, [phase]);

  useEffect(() => {
    if (phase === 'listening') {
      Animated.loop(Animated.sequence([
        Animated.timing(micPulse, { toValue: 1.4, duration: 500, useNativeDriver: false }),
        Animated.timing(micPulse, { toValue: 1,   duration: 500, useNativeDriver: false }),
      ])).start();
    } else {
      micPulse.stopAnimation(); micPulse.setValue(1);
    }
  }, [phase]);

  useEffect(() => {
    if (phase === 'correct') {
      correctAnim.setValue(0);
      Animated.spring(correctAnim, { toValue: 1, useNativeDriver: false, tension: 80, friction: 6 }).start();
    }
  }, [phase]);

  // ── doListenRef: always-fresh listen → evaluate loop ───────────────────────
  const doListenRef = useRef<(session: number) => void>(() => {});

  doListenRef.current = (session: number) => {
    if (sessionRef.current !== session) return;
    setPhase('listening');
    setLastHeard('');
    setNoSpeechMsg('');

    const s    = stepRef.current;
    const hint = s.name; // tells Whisper exactly what sound to expect

    startListening((result: WhisperResult) => {
      if (sessionRef.current !== session) return;

      if (result.noSpeech || !result.transcript) {
        setNoSpeechMsg('Не слышу... попробуй ещё раз');
        setPhase('retrying');
        speak(`${s.name}... Повтори!`, () => {
          if (sessionRef.current !== session) return;
          setTimeout(() => {
            if (sessionRef.current !== session) return;
            doListenRef.current(session);
          }, 700);
        });
        return;
      }

      setNoSpeechMsg('');
      setLastHeard(result.transcript);
      setPhase('checking');

      const decide = (isCorrect: boolean) => {
        if (sessionRef.current !== session) return;

        if (isCorrect) {
          playCorrectGong();
          setPhase('correct');
          setWrongCount(0);
          const congrats = s.exampleWord ? `Молодец! ${s.exampleWord}` : 'Молодец!';
          speak(congrats, () => {
            if (sessionRef.current !== session) return;
            setTimeout(() => {
              if (sessionRef.current !== session) return;
              if (stepIdxRef.current + 1 < lesson.steps.length) {
                setStepIndex((i) => i + 1);
              } else {
                navigation.replace('LessonComplete');
              }
            }, 1200);
          });
        } else {
          playWrongGong();
          const nw = wrongRef.current + 1;
          setWrongCount(nw);
          setPhase('retrying');
          const retryText = nw >= 2
            ? `Слушай ещё раз. ${s.name}. Повтори!`
            : `Нет. Попробуй ещё раз! ${s.name}`;
          speak(retryText, () => {
            if (sessionRef.current !== session) return;
            setTimeout(() => {
              if (sessionRef.current !== session) return;
              doListenRef.current(session);
            }, 700);
          });
        }
      };

      checkAnswerWithAI(result.transcript, s.letter, s.name, s.acceptedAnswers).then(decide);
    }, hint);
  };

  // ── runSequence: TTS letter → mic ────────────────────────────────────────
  const runSequence = useCallback((session: number) => {
    if (sessionRef.current !== session) return;
    setPhase('speaking');
    speak(stepRef.current.name, () => {
      if (sessionRef.current !== session) return;
      // 700ms gap: lets speaker audio drain so echo cancellation doesn't suppress mic
      setTimeout(() => {
        if (sessionRef.current !== session) return;
        doListenRef.current(session);
      }, 700);
    });
  }, [speak]);

  // ── First tap: unlock browser audio + mic ──────────────────────────────────
  const handleStart = useCallback(() => {
    setStarted(true);
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    runSequence(session);
  }, [runSequence]);

  // ── New step ───────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!started) return;
    const session = sessionRef.current + 1;
    sessionRef.current = session;

    stopSpeaking(); stopListening(); resetSTT();
    setPhase('presenting');
    setLastHeard('');
    setNoSpeechMsg('');
    setWrongCount(0);

    const t = setTimeout(() => {
      if (sessionRef.current === session) runSequence(session);
    }, 700);
    return () => clearTimeout(t);
  }, [stepIndex, started]);

  // ── Manual replay ──────────────────────────────────────────────────────────
  const handleReplay = useCallback(() => {
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    stopSpeaking(); stopListening(); resetSTT();
    setLastHeard('');
    runSequence(session);
  }, [speak, stopSpeaking, stopListening, resetSTT, runSequence]);

  // ── Step navigation ────────────────────────────────────────────────────────
  const jumpTo = useCallback((newIndex: number) => {
    stopSpeaking(); stopListening(); resetSTT();
    setStepIndex(newIndex);
  }, [stopSpeaking, stopListening, resetSTT]);

  const handlePrev = useCallback(() => { if (stepIndex > 0) jumpTo(stepIndex - 1); }, [stepIndex, jumpTo]);
  const handleSkip = useCallback(() => { if (stepIndex < lesson.steps.length - 1) jumpTo(stepIndex + 1); }, [stepIndex, lesson.steps.length, jumpTo]);

  // ── Derived ────────────────────────────────────────────────────────────────
  const isCorrect   = phase === 'correct';
  const isListening = phase === 'listening';
  const progress    = (stepIndex / lesson.steps.length) * 100;
  const hasExample  = Boolean(step.exampleEmoji);

  const letterLen      = step.letter.replace(/-/g, '').length;
  const letterFontSize = letterLen <= 1 ? 110 : letterLen <= 2 ? 88 : letterLen <= 4 ? 64 : 48;
  const lowerFontSize  = letterLen <= 1 ? 40  : letterLen <= 2 ? 32 : letterLen <= 4 ? 26 : 22;

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => { stopSpeaking(); stopListening(); navigation.goBack(); }}
          style={styles.backBtn}
        >
          <Text style={styles.backText}>← Назад</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{lesson.title}</Text>
        <Text style={styles.stepCounter}>{stepIndex + 1}/{lesson.steps.length}</Text>
      </View>
      <View style={styles.progressBar}>
        <View style={[styles.progressFill, { width: `${progress}%` as any }]} />
      </View>

      {/* ── START OVERLAY ── */}
      {!started && (
        <View style={styles.overlay}>
          <View style={styles.startCard}>
            <Text style={[styles.startLetter, { fontSize: letterLen <= 2 ? 100 : 60 }]}>
              {step.letter}
            </Text>
            <TouchableOpacity style={styles.startBtn} onPress={handleStart}>
              <Text style={styles.startBtnText}>▶ Начать!</Text>
            </TouchableOpacity>
            <Text style={styles.startHint}>Нажми — буква прозвучит сама</Text>
          </View>
        </View>
      )}

      {/* ── MAIN CONTENT ── */}
      <View style={styles.body}>
        {isCorrect ? (
          <Animated.View style={[styles.successView, { transform: [{ scale: correctAnim }] }]}>
            <Text style={styles.successEmoji}>{hasExample ? step.exampleEmoji : '⭐'}</Text>
            <Text style={styles.successWord}>{hasExample ? step.exampleWord : `«${step.letterLower}»`}</Text>
            <Text style={styles.successSub}>{hasExample ? `«${step.letterLower}»` : 'Правильно!'}</Text>
          </Animated.View>
        ) : (
          <Animated.View style={[
            styles.letterCard,
            isListening          && styles.letterCardListening,
            phase === 'retrying' && styles.letterCardWrong,
            { transform: [{ scale: pulseAnim }] },
          ]}>
            <Text style={[styles.letterText, { fontSize: letterFontSize, lineHeight: letterFontSize * 1.1 }]}>
              {step.letter}
            </Text>
            <Text style={[styles.letterLower, { fontSize: lowerFontSize }]}>
              {step.letterLower}
            </Text>
          </Animated.View>
        )}

        <Text style={[styles.statusText, isCorrect && styles.statusCorrect]}>
          {STATUS[phase]}
        </Text>

        {/* Mic emoji + live volume bar */}
        {(isListening || whisperState === 'processing') && (
          <View style={styles.micRow}>
            <Animated.Text style={[styles.micEmoji, { transform: [{ scale: micPulse }] }]}>
              🎙
            </Animated.Text>
            <View style={styles.volBarBg}>
              <View style={[
                styles.volBarFill,
                { width: `${micLevel}%` as any },
                micLevel > 60 ? styles.volHigh : micLevel > 25 ? styles.volMid : styles.volLow,
              ]} />
            </View>
            <Text style={styles.volPct}>{micLevel}%</Text>
          </View>
        )}

        {/* Live audio result: heard or not */}
        {lastHeard ? (
          <Text style={styles.heardText}>
            Услышал: <Text style={styles.heardValue}>«{lastHeard}»</Text>
          </Text>
        ) : noSpeechMsg ? (
          <Text style={styles.noSpeechText}>{noSpeechMsg}</Text>
        ) : whisperState === 'processing' ? (
          <Text style={styles.processingText}>Обрабатываю...</Text>
        ) : null}

        {!isSupported && (
          <Text style={styles.errorText}>Микрофон недоступен. Используй Chrome или Edge.</Text>
        )}
      </View>

      {/* Footer — prev / replay / skip */}
      {started && (
        <View style={styles.footer}>
          <View style={styles.navRow}>
            <TouchableOpacity
              style={[styles.navBtn, stepIndex === 0 && styles.navBtnDisabled]}
              onPress={handlePrev} disabled={stepIndex === 0}
            >
              <Text style={[styles.navBtnText, stepIndex === 0 && styles.navBtnTextDisabled]}>◀</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.replayBtn} onPress={handleReplay}>
              <Text style={styles.replayText}>🔊 Послушать снова</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.navBtn, stepIndex === lesson.steps.length - 1 && styles.navBtnDisabled]}
              onPress={handleSkip} disabled={stepIndex === lesson.steps.length - 1}
            >
              <Text style={[styles.navBtnText, stepIndex === lesson.steps.length - 1 && styles.navBtnTextDisabled]}>▶</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: '#F0F4FF' },
  header:       { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#4A90D9' },
  backBtn:      { paddingRight: 12 },
  backText:     { color: '#fff', fontSize: 16 },
  headerTitle:  { flex: 1, color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  stepCounter:  { color: '#D4E8FF', fontSize: 14, fontWeight: '600' },
  progressBar:  { height: 6, backgroundColor: '#C8D8F0' },
  progressFill: { height: 6, backgroundColor: '#FFD700' },

  overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', zIndex: 20, backgroundColor: 'rgba(74,144,217,0.92)' },

  startCard:    { backgroundColor: '#fff', borderRadius: 28, padding: 36, alignItems: 'center', gap: 16 },
  startLetter:  { fontWeight: 'bold', color: '#1A2B4A', lineHeight: 110 },
  startBtn:     { backgroundColor: '#4A90D9', paddingHorizontal: 44, paddingVertical: 16, borderRadius: 30 },
  startBtnText: { color: '#fff', fontSize: 22, fontWeight: '800' },
  startHint:    { fontSize: 14, color: '#6B7B9A' },



  body:         { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 18 },
  letterCard:   { width: 220, height: 220, borderRadius: 28, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#4A90D9', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 16, elevation: 8 },
  letterCardListening: { borderWidth: 3, borderColor: '#4CAF50' },
  letterCardWrong:     { borderWidth: 3, borderColor: '#FF5252' },
  letterText:   { fontWeight: 'bold', color: '#1A2B4A' },
  letterLower:  { color: '#6B7B9A', marginTop: -10 },

  successView:  { alignItems: 'center', gap: 8 },
  successEmoji: { fontSize: 110 },
  successWord:  { fontSize: 36, fontWeight: '800', color: '#1A2B4A' },
  successSub:   { fontSize: 15, color: '#6B7B9A' },

  statusText:    { fontSize: 20, fontWeight: '700', color: '#4A6080', textAlign: 'center' },
  statusCorrect: { color: '#2E7D32', fontSize: 26 },

  micRow:    { flexDirection: 'row', alignItems: 'center', gap: 10, width: '90%' as any },
  micEmoji:  { fontSize: 36 },
  volBarBg:  { flex: 1, height: 14, backgroundColor: '#E0E8F8', borderRadius: 7, overflow: 'hidden' },
  volBarFill:{ height: 14, borderRadius: 7 },
  volLow:    { backgroundColor: '#A5D6A7' },
  volMid:    { backgroundColor: '#FFD54F' },
  volHigh:   { backgroundColor: '#EF9A9A' },
  volPct:    { fontSize: 12, color: '#6B7B9A', width: 34, textAlign: 'right' as const },

  heardText:      { fontSize: 16, color: '#4A6080', textAlign: 'center' },
  heardValue:     { fontWeight: '700', color: '#1A2B4A', fontSize: 18 },
  noSpeechText:   { fontSize: 14, color: '#E65100', textAlign: 'center' },
  processingText: { fontSize: 14, color: '#6B7B9A', textAlign: 'center' },
  errorText:      { fontSize: 14, color: '#C62828', textAlign: 'center' },

  footer:   { paddingHorizontal: 16, paddingBottom: 36 },
  navRow:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  navBtn:             { width: 48, height: 48, borderRadius: 24, backgroundColor: '#E8F0FF', alignItems: 'center', justifyContent: 'center' },
  navBtnDisabled:     { backgroundColor: '#F0F0F0' },
  navBtnText:         { fontSize: 20, color: '#4A90D9', fontWeight: '700' },
  navBtnTextDisabled: { color: '#C0C8D8' },
  replayBtn:  { flex: 1, paddingVertical: 14, borderRadius: 20, backgroundColor: '#E8F0FF', alignItems: 'center' },
  replayText: { fontSize: 15, fontWeight: '600', color: '#4A90D9' },
});
