import { createContext, useContext } from 'react';

/** Whether the lock screen is up. A panel drawn above every screen has to hide for it. */
export const Locked = createContext(false);

export const useLocked = (): boolean => useContext(Locked);
