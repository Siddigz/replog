import { StyleSheet, View } from 'react-native';
import type { Muscle } from '../core/types';
import { canOpen } from '../view/muscleGroups';
import type { GroupButton, MuscleButton, MuscleGroup } from '../view/muscleGroups';
import { capital } from '../view/names';
import { Choice, GAP, useColumns } from './Choices';
import { useStill } from './still';
import { colours } from './theme';

interface MuscleGroupsProps {
  groups: readonly GroupButton[];
  open: MuscleGroup | null;
  /** Of the open group. */
  muscles: readonly MuscleButton[];
  onGroup(group: MuscleGroup): void;
  onMuscle(muscle: Muscle): void;
  /** `button` on a sheet. */
  colour: 'card' | 'button';
  /** Rows can have moved up, and with them what is below. */
  onMoved?(): void;
}

const RADIUS = 18;

/** In rows of `columns`, without the rows at the end that are all hidden. */
function rowsOf<Item extends { isHidden: boolean }>(items: readonly Item[], columns: number): Item[][] {
  const rows = Array.from({ length: Math.ceil(items.length / columns) }, (_, i) => items.slice(i * columns, (i + 1) * columns));
  return rows.slice(0, rows.findLastIndex((row) => row.some(({ isHidden }) => !isHidden)) + 1);
}

/** Holds the place of a hidden button, so that the others stay where they are. */
const Gap = ({ columns }: { columns: number }) => <View style={{ width: `${100 / columns}%` }} />;

/** The six groups. The muscles of the open one are right under its row. */
export function MuscleGroups({ groups, open, muscles, onGroup, onMuscle, colour, onMoved }: MuscleGroupsProps) {
  const still = useStill();
  const columns = useColumns();
  const inside = useColumns(GAP);
  const rows = rowsOf(groups, columns);
  const muscleRows = rowsOf(muscles, inside);
  const openRow = muscleRows.length === 0 ? -1 : rows.findIndex((row) => row.some(({ group }) => group === open));
  const back = { backgroundColor: colour === 'card' ? colours.button : colours.background };

  // It has the background that the button of its group stands on, so that both are one shape.
  const panel = (at: number) => (
    <View style={[styles.panel, back, at === 0 && styles.underFirst, at === columns - 1 && styles.underLast]}>
      {muscleRows.map((row) => (
        <View key={row[0].muscle} style={styles.row}>
          {row.map(({ muscle, isChosen, isHidden }) => (isHidden ? <Gap key={muscle} columns={inside} /> : (
            <Choice key={muscle} text={capital(muscle)} isChosen={isChosen} columns={inside} colour={colour} onPress={() => onMuscle(muscle)} />
          )))}
        </View>
      ))}
    </View>
  );

  return (
    <View style={styles.all} {...still.catcher}>
      {rows.map((row, index) => (
        <View key={row[0].group}>
          <View style={styles.row}>
            {row.map(({ group, text, isChosen, isHidden }, at) => (isHidden ? <Gap key={group} columns={columns} /> : (
              <View key={group} style={[{ width: `${100 / columns}%` }, index === openRow && group === open && [styles.tab, back]]}>
                <Choice
                  text={text} label={text === group ? undefined : `${group}, ${text}`} isChosen={isChosen}
                  isOpen={canOpen(group) ? group === open : undefined} columns={1} colour={colour}
                  onPress={() => {
                    if (openRow >= 0 && openRow < index) {
                      still.hold();
                      onMoved?.();
                    }
                    onGroup(group);
                  }}
                />
              </View>
            )))}
          </View>
          {index === openRow && panel(row.findIndex(({ group }) => group === open))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { margin: -GAP / 2 },
  row: { flexDirection: 'row', minHeight: 48 },
  tab: { borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  panel: { padding: GAP / 2, marginBottom: GAP / 2, borderRadius: RADIUS },
  underFirst: { borderTopLeftRadius: 0 },
  underLast: { borderTopRightRadius: 0 },
});
