import type { Places } from '../view/places';
import { Row } from './Card';
import { Switch } from './Switch';
import { Text } from './Text';

/** A switch for each gym and Home, in a sheet. */
export function GymSwitches({ places: { all, isAnywhere }, onSwitch }: { places: Places; onSwitch(gymId: string, on: boolean): void }) {
  return (
    <>
      {isAnywhere && <Text size={15} colour="quiet" style={{ marginBottom: 10 }}>At no gym yet, so it can be suggested at every gym.</Text>}
      {all.map(({ id, name, on }) => (
        <Row key={id} title={name} right={<Switch label={`At ${name}`} on={on} onChange={(next) => onSwitch(id, next)} />} />
      ))}
    </>
  );
}
