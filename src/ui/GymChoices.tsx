import { StyleSheet, View } from 'react-native';
import type { Gym } from '../view/gyms';
import { Press } from './Button';
import { Text } from './Text';
import { colours } from './theme';

interface GymChoicesProps { gyms: Gym[]; chosen: readonly string[]; onPress(gymId: string): void }

/** Gyms to choose any number of, each as wide as its name. All of them are in sight. */
export function GymChoices({ gyms, chosen, onPress }: GymChoicesProps) {
  return (
    <View style={styles.all}>
      {gyms.map(({ id, name }) => {
        const isChosen = chosen.includes(id);
        return (
          <Press
            key={id} name="choice" onPress={() => onPress(id)} accessibilityRole="checkbox" accessibilityState={{ checked: isChosen }}
            style={[styles.one, isChosen && styles.chosen]}
          >
            <Text kind="strong" size={15} lines={2} colour={isChosen ? 'background' : 'text'}>{name}</Text>
          </Press>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  one: { minHeight: 48, minWidth: 48, maxWidth: '100%', justifyContent: 'center', borderRadius: 24, paddingHorizontal: 18, backgroundColor: colours.button },
  chosen: { backgroundColor: colours.text },
});
