import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Press } from './Button';
import { Text } from './Text';
import { EDGE, MAX_SCALE, colours } from './theme';

/** The least width of a button at normal text: that of the longest name. */
const COLUMN = 104;
export const GAP = 8;

interface ChoicesProps<Key extends string> {
  options: { key: Key; text: string }[];
  chosen: readonly Key[];
  onChoose(key: Key): void;
  /** `button` on a sheet. */
  colour?: 'card' | 'button';
}

/** How many equal columns fit, `inset` being the space taken on both sides together. */
export function useColumns(inset = 0): number {
  const { width, fontScale } = useWindowDimensions();
  return Math.max(2, Math.floor((width - 2 * EDGE - inset + GAP) / (COLUMN * Math.min(Math.max(fontScale, 1), MAX_SCALE))));
}

interface ChoiceProps {
  text: string;
  /** Read out by TalkBack in place of the text. */
  label?: string;
  isChosen: boolean;
  /** For one that opens something. */
  isOpen?: boolean;
  columns: number;
  colour: 'card' | 'button';
  onPress(): void;
}

export function Choice({ text, label, isChosen, isOpen, columns, colour, onPress }: ChoiceProps) {
  return (
    <Press
      name="choice" onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: isChosen, expanded: isOpen }}
      style={[styles.button, { width: `${100 / columns}%` }]}
    >
      <View style={[styles.drawn, { backgroundColor: isChosen ? colours.text : colours[colour] }]}>
        <Text kind="strong" size={15} lines={1} colour={isChosen ? 'background' : 'text'}>{text}</Text>
      </View>
    </Press>
  );
}

/** Buttons in equal columns, for more than fit in one row. All of them are in sight. */
export function Choices<Key extends string>({ options, chosen, onChoose, colour = 'button' }: ChoicesProps<Key>) {
  const columns = useColumns();
  return (
    <View style={styles.buttons}>
      {options.map(({ key, text }) => (
        <Choice key={key} text={text} isChosen={chosen.includes(key)} columns={columns} colour={colour} onPress={() => onChoose(key)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // The space around what is drawn belongs to the buttons, so that each is 48 high and none overlap.
  buttons: { flexDirection: 'row', flexWrap: 'wrap', margin: -GAP / 2 },
  button: { minHeight: 48, padding: GAP / 2 },
  drawn: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
});
