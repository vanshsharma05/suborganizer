import { questionFor, wordsFor } from './checks';
import { useLedger } from './ledger';
import { usePopup } from './popup';
import type { Draft } from './understand';

/** Asks about anything odd in a new entry, then saves it. Nothing odd saves at once. */
export function useCheck(): (draft: Draft, save: () => void) => void {
  const ledger = useLedger();
  const { ask } = usePopup();
  return (draft, save) => {
    const question = questionFor(draft, ledger);
    // A form has every blank filled in before it can be saved.
    if (!question || question.stops) return save();
    const { title, body, yes } = wordsFor(question.ask, draft, ledger.money);
    ask({ title, body, icon: 'help', stay: 'Go back', answers: [{ label: yes, onPress: save }] });
  };
}
