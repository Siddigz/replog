import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import {
  GROUPS, areasOf, choicesOf, groupButtons, muscleButtons, musclesOf, readGroupOrder, takeOff, tapBody, tapGroup, tapMuscle, tapOnSheet, toggled,
} from '../view/muscleGroups';
import type { MuscleGroup, Picked, Works } from '../view/muscleGroups';
import { useApp } from './app';
import { Body } from './Body';
import { MuscleGroups } from './MuscleGroups';
import { colours } from './theme';

function SmallBody({ muscles, onPress }: { muscles: readonly Muscle[]; onPress(muscle: Muscle): void }) {
  return (
    <View style={styles.body}>
      <Body height={148} colours={Object.fromEntries(muscles.map((muscle) => [muscle, colours.muscle]))} onPress={onPress} />
    </View>
  );
}

interface MusclePickerProps {
  chosen: readonly Muscle[];
  /** Gets how to change them, so that two quick taps both count. */
  onChange(change: (muscles: Muscle[]) => Muscle[]): void;
  /** The group that is open at first. */
  start?: MuscleGroup | null;
  /** The buttons and what is below them moved. The sheet has to be still for a moment. */
  onMoved(): void;
}

/** On a sheet: the main muscles of an exercise, on the body and in groups. Any number can be chosen. */
export function MusclePicker({ chosen, onChange, start = null, onMoved }: MusclePickerProps) {
  const app = useApp();
  const [open, setOpen] = useState(start);
  const [order, setOrder] = useState<readonly MuscleGroup[] | null>(null);
  useEffect(() => { readGroupOrder(app.store).then(setOrder, () => setOrder(GROUPS)); }, [app]);
  const toggle = (muscle: Muscle) => onChange((muscles) => toggled(muscles, muscle));
  const picked = { choices: choicesOf(chosen), open };
  return (
    <>
      <SmallBody muscles={chosen} onPress={toggle} />
      {/* Out of sight for the moment that the order is read, or they would change places. */}
      <View style={order === null && styles.unseen}>
        <MuscleGroups
          colour="button" groups={groupButtons(picked, null, order ?? GROUPS)} open={open} muscles={muscleButtons(picked, null)} onMoved={onMoved}
          onGroup={(group) => {
            const tapped = tapOnSheet(open, group);
            // A sheet grows from the bottom, so then everything in it moves.
            if (tapped.open !== open) onMoved();
            setOpen(tapped.open);
            if (tapped.muscle) toggle(tapped.muscle);
          }}
          onMuscle={toggle}
        />
      </View>
    </>
  );
}

interface FindMusclesProps {
  picked: Picked;
  /** Gets how to change it, so that two quick taps both count. */
  onChange(change: (picked: Picked) => Picked): void;
  works: Works;
  order: readonly MuscleGroup[];
  hasBody: boolean;
  /** Leaves only the groups that were chosen, to take off again. */
  isTyping: boolean;
  onMoved(): void;
}

/** In Find: what an exercise has to work. A group is a choice by itself, and what goes with no exercise is hidden. */
export function FindMuscles({ picked, onChange, works, order, hasBody, isTyping, onMoved }: FindMusclesProps) {
  // One that is taken off while typing leaves its place empty, or the next one would come under the finger.
  const [kept, setKept] = useState<readonly MuscleGroup[]>([]);
  useEffect(() => { if (!isTyping) setKept(picked.choices.map(({ group }) => group)); }, [isTyping, picked]);
  const shown = isTyping ? { ...picked, open: null } : picked;
  const groups = groupButtons(shown, works, isTyping ? order.filter((group) => kept.includes(group)) : order);
  return (
    <>
      {hasBody && <SmallBody muscles={areasOf(picked).flatMap(musclesOf)} onPress={(muscle) => onChange((now) => tapBody(now, muscle))} />}
      <MuscleGroups
        colour="card" groups={isTyping ? groups.map((one) => ({ ...one, isHidden: !one.isChosen })) : groups}
        open={shown.open} muscles={muscleButtons(shown, works)} onMoved={onMoved}
        onGroup={(group) => onChange((now) => (isTyping ? takeOff : tapGroup)(now, group))} onMuscle={(muscle) => onChange((now) => tapMuscle(now, muscle))}
      />
    </>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', marginBottom: 8 },
  unseen: { opacity: 0 },
});
