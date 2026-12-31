import { useSegments } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { isAlive, note, noteErrors } from '../device/trace';
import { screenOf } from '../view/trace';
import { sheets } from './Sheet';

const EVERY_MS = 1000;

/** Notes which screen is in front and what fails, and tells the phone that the app still moves. */
export function useTrace(): void {
  const segments: readonly string[] = useSegments();
  const name = screenOf(segments);
  useEffect(() => note({ what: 'screen', name }), [name]);
  useEffect(() => {
    noteErrors();
    const beat = () => { if (AppState.currentState === 'active') isAlive(sheets.count()); };
    beat();
    const timer = setInterval(beat, EVERY_MS);
    return () => clearInterval(timer);
  }, []);
}
