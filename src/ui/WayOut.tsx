import { Linking, View } from 'react-native';
import { RELEASES } from '../view/updates';
import { Press } from './Button';
import { Text } from './Text';

/** How to get a version by hand when the app cannot do it, or does not work. */
export function WayOut() {
  return (
    <View>
      <Text colour="quiet">You can also install the newest version from this page. Your data stays, as long as you do not remove RepLog.</Text>
      <Press
        accessibilityRole="link" onPress={() => { Linking.openURL(RELEASES).catch(() => {}); }}
        style={{ minHeight: 48, justifyContent: 'center' }}
      >
        <Text style={{ textDecorationLine: 'underline' }}>{RELEASES.replace('https://', '')}</Text>
      </Press>
    </View>
  );
}
