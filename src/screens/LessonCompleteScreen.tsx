import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { speakRussian } from '../utils/lessonHelpers';

export default function LessonCompleteScreen() {
  const navigation = useNavigation();

  useEffect(() => {
    setTimeout(() => speakRussian('Молодец! Урок завершён!'), 400);
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.emoji}>🎉</Text>
        <Text style={styles.title}>Молодец!</Text>
        <Text style={styles.subtitle}>Ты выучил все буквы этого урока!</Text>
        <Text style={styles.stars}>⭐⭐⭐</Text>

        <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('Home' as never)}>
          <Text style={styles.buttonText}>На главную</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF8E1',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emoji: {
    fontSize: 80,
    marginBottom: 16,
  },
  title: {
    fontSize: 40,
    fontWeight: 'bold',
    color: '#E65100',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 18,
    color: '#5D4037',
    textAlign: 'center',
    marginBottom: 20,
  },
  stars: {
    fontSize: 36,
    marginBottom: 40,
    letterSpacing: 8,
  },
  button: {
    backgroundColor: '#4A90D9',
    paddingHorizontal: 40,
    paddingVertical: 16,
    borderRadius: 30,
    shadowColor: '#4A90D9',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
});
