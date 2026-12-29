import { useState } from 'react';
import { addGym } from '../view/gyms';
import { useApp } from './app';
import { Button } from './Button';
import { Field } from './Field';
import { Sheet } from './Sheet';
import { Text } from './Text';

export function NewGymSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { store } = useApp();
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false);

  const close = () => {
    setName('');
    setFailed(false);
    onClose();
  };
  const save = () => { addGym(store, name).then(close, () => setFailed(true)); };

  return (
    <Sheet title="Add a gym" open={open} onClose={close}>
      <Field label="Name" value={name} onChange={setName} focus />
      {failed && <Text style={{ marginBottom: 14 }}>That was not saved. Try again.</Text>}
      <Button kind="main" text="Save" disabled={!name.trim()} onPress={save} />
    </Sheet>
  );
}
