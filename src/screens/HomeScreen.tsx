import React from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  StatusBar,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import lessonsData from '../data/lessons.json';
import { RootStackParamList } from '../../App';

type HomeNavProp = NativeStackNavigationProp<RootStackParamList, 'Home'>;

export default function HomeScreen() {
  const navigation = useNavigation<HomeNavProp>();
  const lessons = lessonsData.lessons;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#4A90D9" />
      <View style={styles.header}>
        <Text style={styles.headerTitle}>🇷🇺 Русский Алфавит</Text>
        <Text style={styles.headerSubtitle}>Учим буквы вместе!</Text>
      </View>

      <FlatList
        data={lessons}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => (
          <TouchableOpacity
            style={styles.lessonCard}
            onPress={() => navigation.navigate('Lesson', { lessonId: item.id })}
            activeOpacity={0.85}
          >
            <Text style={styles.lessonIcon}>{item.icon}</Text>
            <View style={styles.lessonInfo}>
              <Text style={styles.lessonTitle}>{item.title}</Text>
              <Text style={styles.lessonDesc}>{item.description}</Text>
              <Text style={styles.lessonSteps}>{item.steps.length} букв</Text>
            </View>
            <Text style={styles.arrow}>▶</Text>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F0F4FF',
  },
  header: {
    backgroundColor: '#4A90D9',
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: 'center',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 16,
    color: '#D4E8FF',
  },
  list: {
    padding: 16,
    gap: 12,
  },
  lessonCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#4A90D9',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 3,
    marginBottom: 12,
  },
  lessonIcon: {
    fontSize: 36,
    marginRight: 14,
  },
  lessonInfo: {
    flex: 1,
  },
  lessonTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1A2B4A',
    marginBottom: 2,
  },
  lessonDesc: {
    fontSize: 13,
    color: '#6B7B9A',
    marginBottom: 4,
  },
  lessonSteps: {
    fontSize: 12,
    color: '#4A90D9',
    fontWeight: '600',
  },
  arrow: {
    fontSize: 18,
    color: '#4A90D9',
    marginLeft: 8,
  },
});
