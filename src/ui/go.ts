import { useFocusEffect, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useCallback, useRef } from 'react';

/**
 * Opens another screen. Taps after the first do nothing until this screen is in front again, so a double tap opens one.
 * `to` can also be work that ends with the address. When it fails, this screen can be left again.
 */
export function useGo(): (to: Href | (() => Promise<Href>)) => Promise<void> {
  const router = useRouter();
  const leaving = useRef(false);
  useFocusEffect(useCallback(() => { leaving.current = false; }, []));

  return async (to) => {
    if (leaving.current) return;
    leaving.current = true;
    try {
      router.push(typeof to === 'function' ? await to() : to);
    } catch (error) {
      leaving.current = false;
      throw error;
    }
  };
}
