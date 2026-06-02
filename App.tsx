import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import HomeScreen             from './src/screens/HomeScreen';
import LessonScreen           from './src/screens/LessonScreen';
import LessonCompleteScreen   from './src/screens/LessonCompleteScreen';
import SyllableConnectScreen  from './src/screens/SyllableConnectScreen';

export type RootStackParamList = {
  Home:             undefined;
  Lesson:           { lessonId: string };
  SyllableConnect:  { lessonId: string };
  LessonComplete:   undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Home"            component={HomeScreen} />
        <Stack.Screen name="Lesson"          component={LessonScreen} />
        <Stack.Screen name="SyllableConnect" component={SyllableConnectScreen} />
        <Stack.Screen name="LessonComplete"  component={LessonCompleteScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
