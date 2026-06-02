import React from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, SafeAreaView, StatusBar,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import lessonsData   from '../data/lessons.json';
import syllableData  from '../data/syllableLessons.json';
import { RootStackParamList } from '../../App';

type HomeNavProp = NativeStackNavigationProp<RootStackParamList, 'Home'>;

type ListItem =
  | { kind: 'letter';   id: string; title: string; description: string; icon: string; count: number }
  | { kind: 'syllable'; id: string; title: string; description: string; icon: string; count: number };

export default function HomeScreen() {
  const navigation = useNavigation<HomeNavProp>();

  const items: ListItem[] = [
    ...lessonsData.lessons.map(l => ({
      kind: 'letter'  as const,
      id: l.id, title: l.title, description: l.description, icon: l.icon,
      count: l.steps.length,
    })),
    ...syllableData.lessons.map(l => ({
      kind: 'syllable' as const,
      id: l.id, title: l.title, description: l.description, icon: l.icon,
      count: l.correctPairs.length,
    })),
  ];

  const handlePress = (item: ListItem) => {
    if (item.kind === 'letter') {
      navigation.navigate('Lesson', { lessonId: item.id });
    } else {
      navigation.navigate('SyllableConnect', { lessonId: item.id });
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#4A90D9" />
      <View style={styles.header}>
        <Text style={styles.headerTitle}>🇷🇺 Русский Алфавит</Text>
        <Text style={styles.headerSubtitle}>Учим буквы вместе!</Text>
      </View>

      <FlatList
        data={items}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.lessonCard}
            onPress={() => handlePress(item)}
            activeOpacity={0.85}
          >
            <Text style={styles.lessonIcon}>{item.icon}</Text>
            <View style={styles.lessonInfo}>
              <Text style={styles.lessonTitle}>{item.title}</Text>
              <Text style={styles.lessonDesc}>{item.description}</Text>
              <Text style={styles.lessonSteps}>
                {item.kind === 'letter'
                  ? `${item.count} букв`
                  : `${item.count} слова`}
              </Text>
            </View>
            <View style={[styles.badge, item.kind === 'syllable' && styles.badgeSyllable]}>
              <Text style={styles.badgeText}>
                {item.kind === 'letter' ? '🔤' : '🔗'}
              </Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: '#F0F4FF' },
  header:       { backgroundColor: '#4A90D9', paddingVertical: 28, paddingHorizontal: 24, alignItems: 'center', borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  headerTitle:  { fontSize: 28, fontWeight: 'bold', color: '#fff', marginBottom: 4 },
  headerSubtitle: { fontSize: 16, color: '#D4E8FF' },
  list:         { padding: 16, gap: 12 },
  lessonCard:   { backgroundColor: '#fff', borderRadius: 16, padding: 18, flexDirection: 'row', alignItems: 'center', shadowColor: '#4A90D9', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 6, elevation: 3, marginBottom: 12 },
  lessonIcon:   { fontSize: 36, marginRight: 14 },
  lessonInfo:   { flex: 1 },
  lessonTitle:  { fontSize: 17, fontWeight: '700', color: '#1A2B4A', marginBottom: 2 },
  lessonDesc:   { fontSize: 13, color: '#6B7B9A', marginBottom: 4 },
  lessonSteps:  { fontSize: 12, color: '#4A90D9', fontWeight: '600' },
  badge:        { width: 40, height: 40, borderRadius: 20, backgroundColor: '#E8F0FF', alignItems: 'center', justifyContent: 'center' },
  badgeSyllable:{ backgroundColor: '#FFF0E0' },
  badgeText:    { fontSize: 18 },
});
