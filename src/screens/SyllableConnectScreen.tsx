import React, { useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, SafeAreaView, Animated,
} from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import syllableLessons from '../data/syllableLessons.json';
import { speakRussian } from '../utils/lessonHelpers';
import { playCorrectGong, playWrongGong } from '../utils/sounds';
import { RootStackParamList } from '../../App';

type SCRouteProp = RouteProp<RootStackParamList, 'SyllableConnect'>;
type SCNavProp   = NativeStackNavigationProp<RootStackParamList, 'SyllableConnect'>;

interface CorrectPair { left: string; right: string; word: string; emoji: string; }
interface ItemLayout  { x: number; y: number; width: number; height: number; }

const LINE_COLORS = ['#4A90D9', '#E87040', '#7C4DFF', '#2E7D32'];

// Rotated View "line" between two points (center-origin rotation safe in RN)
function LineView({ x1, y1, x2, y2, color }: { x1:number; y1:number; x2:number; y2:number; color:string }) {
  const dx = x2 - x1, dy = y2 - y1;
  const len   = Math.sqrt(dx * dx + dy * dy);
  const angle = Math.atan2(dy, dx) * (180 / Math.PI);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  return (
    <View style={{
      position: 'absolute',
      left: mx - len / 2,
      top:  my - 4,
      width: len,
      height: 8,
      backgroundColor: color,
      borderRadius: 4,
      transform: [{ rotate: `${angle}deg` }],
    }} />
  );
}

export default function SyllableConnectScreen() {
  const navigation = useNavigation<SCNavProp>();
  const route      = useRoute<SCRouteProp>();
  const lesson     = syllableLessons.lessons.find(l => l.id === route.params.lessonId)!;

  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [connections,  setConnections]  = useState<CorrectPair[]>([]);
  const [wrongRight,   setWrongRight]   = useState<string | null>(null);
  const [wrongLeft,    setWrongLeft]    = useState<string | null>(null);

  // Layout tracking — positions relative to the game area container
  const [leftColLayout,  setLeftColLayout]  = useState<ItemLayout | null>(null);
  const [rightColLayout, setRightColLayout] = useState<ItemLayout | null>(null);
  const [leftLayouts,  setLeftLayouts]  = useState<{[k:string]: ItemLayout}>({});
  const [rightLayouts, setRightLayouts] = useState<{[k:string]: ItemLayout}>({});

  const connectedLeft  = (s: string) => connections.some(c => c.left  === s);
  const connectedRight = (s: string) => connections.some(c => c.right === s);

  const handleLeft = useCallback((syl: string) => {
    if (connectedLeft(syl)) return;
    setSelectedLeft(p => p === syl ? null : syl);
  }, [connections]);

  const handleRight = useCallback((syl: string) => {
    if (!selectedLeft || connectedRight(syl)) return;

    const pair = (lesson.correctPairs as CorrectPair[])
      .find(p => p.left === selectedLeft && p.right === syl);

    if (pair) {
      playCorrectGong();
      const next = [...connections, pair];
      setConnections(next);
      setSelectedLeft(null);
      speakRussian(pair.word);

      if (next.length === lesson.correctPairs.length) {
        setTimeout(() => {
          speakRussian('Молодец! Все слова составлены!', () => {
            navigation.replace('LessonComplete');
          });
        }, 900);
      }
    } else {
      playWrongGong();
      setWrongRight(syl);
      setWrongLeft(selectedLeft);
      setTimeout(() => { setWrongRight(null); setWrongLeft(null); setSelectedLeft(null); }, 700);
    }
  }, [selectedLeft, connections, lesson]);

  // Compute line endpoints from stored layouts
  const linePoints = (left: string, right: string) => {
    if (!leftColLayout || !rightColLayout) return null;
    const li = leftLayouts[left];
    const ri = rightLayouts[right];
    if (!li || !ri) return null;
    return {
      x1: leftColLayout.x  + li.x + li.width,
      y1: leftColLayout.y  + li.y + li.height / 2,
      x2: rightColLayout.x + ri.x,
      y2: rightColLayout.y + ri.y + ri.height / 2,
    };
  };

  const colorFor = (left: string) =>
    LINE_COLORS[lesson.leftSyllables.indexOf(left) % LINE_COLORS.length];

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backText}>← Назад</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{lesson.title}</Text>
        <Text style={styles.scoreText}>{connections.length}/{lesson.correctPairs.length}</Text>
      </View>

      <Text style={styles.instruction}>Нажми слог слева, потом справа — составь слово!</Text>

      {/* Game area */}
      <View style={styles.gameArea}>

        {/* Lines overlay (non-interactive) */}
        <View style={styles.linesOverlay}>
          {connections.map(c => {
            const pts = linePoints(c.left, c.right);
            if (!pts) return null;
            return <LineView key={`${c.left}-${c.right}`} {...pts} color={colorFor(c.left)} />;
          })}
        </View>

        {/* Left column */}
        <View
          style={styles.leftCol}
          onLayout={e => setLeftColLayout(e.nativeEvent.layout)}
        >
          {(lesson.leftSyllables as string[]).map(s => {
            const done     = connectedLeft(s);
            const selected = selectedLeft === s;
            const wrong    = wrongLeft === s;
            return (
              <TouchableOpacity
                key={s}
                style={[
                  styles.btn,
                  selected && styles.btnSelected,
                  done     && styles.btnDone,
                  wrong    && styles.btnWrong,
                ]}
                onPress={() => handleLeft(s)}
                onLayout={e => setLeftLayouts(p => ({ ...p, [s]: e.nativeEvent.layout }))}
                disabled={done}
                activeOpacity={0.75}
              >
                <Text style={[styles.btnText, done && styles.btnTextDone]}>{s}</Text>
                {done && <Text style={styles.tick}> ✓</Text>}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Right column */}
        <View
          style={styles.rightCol}
          onLayout={e => setRightColLayout(e.nativeEvent.layout)}
        >
          {(lesson.rightSyllables as string[]).map(s => {
            const done     = connectedRight(s);
            const wrong    = wrongRight === s;
            const target   = !!selectedLeft && !done;
            return (
              <TouchableOpacity
                key={s}
                style={[
                  styles.btn,
                  done   && styles.btnDone,
                  wrong  && styles.btnWrong,
                  target && styles.btnTargetable,
                ]}
                onPress={() => handleRight(s)}
                onLayout={e => setRightLayouts(p => ({ ...p, [s]: e.nativeEvent.layout }))}
                disabled={done}
                activeOpacity={0.75}
              >
                <Text style={[styles.btnText, done && styles.btnTextDone]}>{s}</Text>
                {done && <Text style={styles.tick}>✓ </Text>}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Matched words */}
      {connections.length > 0 && (
        <View style={styles.wordsRow}>
          {connections.map(c => (
            <View key={c.word} style={[styles.wordCard, { borderColor: colorFor(c.left) }]}>
              <Text style={styles.wordEmoji}>{c.emoji}</Text>
              <Text style={[styles.wordText, { color: colorFor(c.left) }]}>{c.word}</Text>
            </View>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container:   { flex: 1, backgroundColor: '#F0F4FF' },

  header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#4A90D9' },
  backBtn:     { paddingRight: 12 },
  backText:    { color: '#fff', fontSize: 16 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  scoreText:   { color: '#D4E8FF', fontSize: 15, fontWeight: '700' },

  instruction: { textAlign: 'center', color: '#4A6080', fontSize: 14, marginVertical: 12, paddingHorizontal: 16 },

  gameArea: {
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },

  linesOverlay: {
    position: 'absolute', left: 12, top: 8, right: 12, bottom: 8,
    // non-interactive — touches pass through
    pointerEvents: 'none' as any,
  },

  leftCol:  { flex: 1, justifyContent: 'space-evenly', alignItems: 'flex-end',  paddingRight: 20 },
  rightCol: { flex: 1, justifyContent: 'space-evenly', alignItems: 'flex-start', paddingLeft: 20 },

  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderWidth: 2,
    borderColor: '#C8D8F0',
    minWidth: 80,
    justifyContent: 'center',
    shadowColor: '#4A90D9',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  btnSelected:   { borderColor: '#4A90D9', backgroundColor: '#E8F4FF', shadowOpacity: 0.25 },
  btnTargetable: { borderColor: '#A0C8F0', backgroundColor: '#F0F8FF' },
  btnDone:       { borderColor: '#4CAF50', backgroundColor: '#F1F8F1' },
  btnWrong:      { borderColor: '#EF5350', backgroundColor: '#FFF0F0' },

  btnText:     { fontSize: 26, fontWeight: '800', color: '#1A2B4A' },
  btnTextDone: { color: '#4CAF50' },
  tick:        { fontSize: 18, color: '#4CAF50', fontWeight: '700' },

  wordsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    padding: 16,
  },
  wordCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 2,
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  wordEmoji: { fontSize: 22 },
  wordText:  { fontSize: 20, fontWeight: '800' },
});
