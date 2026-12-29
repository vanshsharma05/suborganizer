/** Whether the questions at the start have been answered or skipped. */

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'welcome.done.v1';

export async function isWelcomed(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY).catch(() => null)) !== null;
}

/** If this cannot be stored, the questions come once more and can be skipped. */
export async function markWelcomed(): Promise<void> {
  await AsyncStorage.setItem(KEY, 'yes').catch(() => {});
}
