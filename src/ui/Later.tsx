import { useRouter } from 'expo-router';
import { Header } from './Header';
import { Screen } from './Screen';
import { Text } from './Text';

/** Holds the place of a screen that is not built yet. */
export function Later({ title }: { title: string }) {
  const router = useRouter();
  return (
    <Screen>
      <Header title={title} onBack={() => router.back()} />
      <Text colour="quiet" style={{ marginTop: 16 }}>This screen is not ready yet.</Text>
    </Screen>
  );
}
