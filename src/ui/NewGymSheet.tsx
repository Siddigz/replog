import { useEffect, useState } from 'react';
import { addGym } from '../view/gyms';
import { useApp } from './app';
import { Button } from './Button';
import { Field } from './Field';
import { useSave } from './save';
import { Sheet } from './Sheet';
import { Text } from './Text';

interface NewGymSheetProps {
  open: boolean;
  onClose(): void;
  /** Gets the name of a gym that could not be saved after the sheet was closed. */
  onFailedLate(name: string): void;
}

export function NewGymSheet({ open, onClose, onFailedLate }: NewGymSheetProps) {
  const app = useApp();
  const [name, setName] = useState('');
  const { failed, save } = useSave(open, onClose);
  useEffect(() => { if (open) setName(''); }, [open]);

  const wanted = name.trim();
  const press = () => {
    if (wanted) save({ work: () => addGym(app.store, wanted, app.now()), onFailedLate: () => onFailedLate(wanted) });
  };

  return (
    <Sheet title="Add a gym" open={open} onClose={onClose}>
      <Field label="Name" value={name} onChange={setName} focus onDone={press} />
      {failed && <Text style={{ marginBottom: 14 }}>That was not saved. Try again.</Text>}
      <Button kind="main" text="Save" disabled={!wanted} onPress={press} />
    </Sheet>
  );
}
