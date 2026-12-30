import { useEffect, useState } from 'react';
import { addGym } from '../view/gyms';
import { useApp } from './app';
import { NOT_SAVED, savePlaceHere } from './arrival';
import { Button } from './Button';
import { Row } from './Card';
import { Field } from './Field';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Switch } from './Switch';
import { Text } from './Text';

interface NewGymSheetProps {
  open: boolean;
  onClose(): void;
  /** Gets the name of a gym that could not be saved after the sheet was closed. */
  onFailedLate(name: string): void;
  /** Gets whether the place was saved too, which can take until after the sheet closed. */
  onPlace(text: string): void;
}

export function NewGymSheet({ open, onClose, onFailedLate, onPlace }: NewGymSheetProps) {
  const app = useApp();
  const [name, setName] = useState('');
  const [isThere, setThere] = useState(false);
  const { failed, save } = useSave(open, onClose);
  useEffect(() => {
    if (!open) return;
    setName('');
    setThere(false);
  }, [open]);

  const wanted = name.trim();
  const press = () => {
    if (!wanted) return;
    save({
      async work() {
        const gymId = await addGym(app.store, wanted, app.now());
        // The gym is there already, so nothing waits for its place.
        if (isThere) {
          void savePlaceHere(app, gymId).then((problem) => {
            onPlace(problem ? `${NOT_SAVED} ${problem.text}` : `Saved where ${wanted} is`);
          });
        }
      },
      onFailedLate: () => onFailedLate(wanted),
    });
  };

  return (
    <Sheet title="Add a gym" open={open} onClose={onClose}>
      <Field label="Name" value={name} onChange={setName} focus onDone={press} />
      <Row
        title="I’m there now" detail="Saves where it is, to choose it when you arrive"
        right={<Switch label="I’m there now" on={isThere} onChange={setThere} />}
      />
      {failed && <Text style={{ marginBottom: 14 }}>That was not saved. Try again.</Text>}
      <Button kind="main" text="Save" disabled={!wanted} style={{ marginTop: 14 }} onPress={press} />
    </Sheet>
  );
}
