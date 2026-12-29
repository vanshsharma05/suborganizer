/** Makes a PDF and shares it. The first one is free; after that it is Pro. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState } from 'react';
import type { Want } from './paywall';
import { usePurchases } from './purchases';
import { sharePdf } from './share-files';

/** Set once the free one has been used. See session-data.ts. */
const FREE_PDF_KEY = 'pdf.free.v1';

type PdfKind = Extract<Want, 'report' | 'claim' | 'statement'>;

export function usePdf(): {
  make: (kind: PdfKind, name: string, html: () => string) => Promise<void>;
  /** The one being made. */
  busy: PdfKind | null;
  problem: string | null;
  /** What to show the paywall for, once one more is asked for without Pro. */
  locked: PdfKind | null;
  unlock: () => void;
} {
  const { unlocked } = usePurchases();
  const [busy, setBusy] = useState<PdfKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [locked, setLocked] = useState<PdfKind | null>(null);

  const make = async (kind: PdfKind, name: string, html: () => string): Promise<void> => {
    if (busy) return;
    setProblem(null);
    if (!unlocked && (await AsyncStorage.getItem(FREE_PDF_KEY).catch(() => null))) return setLocked(kind);
    setBusy(kind);
    try {
      await sharePdf(html(), name);
      if (!unlocked) await AsyncStorage.setItem(FREE_PDF_KEY, '1').catch(() => {});
    } catch {
      setProblem('Could not make the PDF. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return { make, busy, problem, locked, unlock: () => setLocked(null) };
}
