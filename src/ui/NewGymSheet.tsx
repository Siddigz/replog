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
  /** Starts with "I’m there now" on. */
  isHere?: boolean;
  onClose(): void;
  /** Gets the name of a gym that could not be saved after the sheet was closed. */
  onFailedLate(name: string): void;
  /** Gets whether the place was saved too. */
  onPlace(text: string): void;
  onAdded?(): void;
}

export function NewGymSheet({ open, isHere = false, onClose, onFailedLate, onPlace, onAdded }: NewGymSheetProps) {
  const app = useApp();
  const [name, setName] = useState('');
  const [isThere, setThere] = useState(false);
  const [isLocating, setLocating] = useState(false);
  const { failed, save } = useSave(open, onClose);
  useEffect(() => {
    if (!open) return;
    setName('');
    setThere(isHere);
  }, [open]);

  const wanted = name.trim();
  const press = () => {
    if (!wanted) return;
    let placeText: string | null = null;
    save({
      async work() {
        setLocating(isThere);
        try {
          const gymId = await addGym(app.store, wanted, app.now());
          if (!isThere) return;
          const problem = await savePlaceHere(app, gymId);
          placeText = problem ? `${NOT_SAVED} ${problem.text}` : `Saved where ${wanted} is`;
        } finally {
          setLocating(false);
        }
      },
      onSaved: () => {
        onAdded?.();
        if (placeText) onPlace(placeText);
      },
      onFailedLate: () => onFailedLate(wanted),
    });
  };
  // While its place is being saved, this stays open, so that a failure is seen.
  const close = () => { if (!isLocating) onClose(); };

  return (
    <Sheet name="add gym" title="Add a gym" open={open} onClose={close}>
      <Field label="Name" value={name} onChange={setName} focus onDone={press} />
      <Row
        title="I’m there now" detail="Saves where it is, to choose it when you arrive"
        right={<Switch label="I’m there now" on={isThere} onChange={setThere} />}
      />
      {failed && <Text style={{ marginBottom: 14 }}>That was not saved. Try again.</Text>}
      <Button kind="main" text={isLocating ? 'Finding you' : 'Save'} disabled={!wanted || isLocating} style={{ marginTop: 14 }} onPress={press} />
    </Sheet>
  );
}
