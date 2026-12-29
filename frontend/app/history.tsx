import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { listHistory, type Change } from '@/src/api';
import { fmtMoney } from '@/src/currency';
import { dayOf } from '@/src/dates';
import { describeChange } from '@/src/history';
import { dayLabel } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { Press, Skeleton } from '@/src/motion';
import { usePopup } from '@/src/popup';
import { Text } from '@/src/text';
import { themed } from '@/src/theme';
import { Card, CategoryIcon, Empty, Header, Notice, Row, Screen, SectionTitle } from '@/src/ui';

/** One list for each day, in the order they came. */
function byDay(changes: readonly Change[]): [string, Change[]][] {
  const days = new Map<string, Change[]>();
  for (const c of changes) {
    const day = dayOf(c.at);
    days.set(day, [...(days.get(day) ?? []), c]);
  }
  return [...days];
}

/** Everything changed or deleted lately, each with a way back. */
export default function History() {
  const s = useStyles();
  const { today, currency, loans, undoChange } = useLedger();
  const { done } = usePopup();
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<number | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setProblem(null);
    try {
      setChanges(await listHistory());
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not load your changes.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const undo = async (id: number): Promise<void> => {
    setUndoing(id);
    setProblem(null);
    try {
      await undoChange(id);
      done('Put back', 'undone');
      await load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not undo that.');
    } finally {
      setUndoing(null);
    }
  };

  return (
    <Screen header={<Header title="Changes" />} onRefresh={load}>
      {problem && <Notice text={problem} action={changes === null ? 'Try again' : undefined} onAction={() => void load()} />}
      {changes === null && !problem && <View style={s.loading}><Skeleton height={76} /><Skeleton height={76} /><Skeleton height={76} /></View>}
      {changes?.length === 0 && (
        <Empty icon="time" title="No changes yet" body="When you change or delete something, it is kept here for 90 days so you can put it back." />
      )}
      {byDay(changes ?? []).map(([day, list]) => (
        <React.Fragment key={day}>
          <SectionTitle title={dayLabel(day, today)} />
          <Card style={s.list}>
            {list.map((change, i) => {
              // Money given back is in the currency of its loan.
              const own = loans.find((l) => l.id === change.before.loan_id)?.currency ?? currency;
              const { title, detail, icon, canUndo } = describeChange(change, fmtMoney, own);
              return (
                <Row
                  key={change.id}
                  lead={<CategoryIcon category="Other" icon={icon} />}
                  title={title}
                  detail={detail}
                  right={
                    change.undone_at ? <Text kind="label" tone="muted">Undone</Text>
                    : canUndo ? (
                      <Press onPress={() => void undo(change.id)} disabled={undoing !== null} hitSlop={14} label={`Undo. ${title}`} testID={`undo-${change.id}`}>
                        <Text kind="label" tone="accent">{undoing === change.id ? 'Wait' : 'Undo'}</Text>
                      </Press>
                    ) : null
                  }
                  last={i === list.length - 1}
                />
              );
            })}
          </Card>
        </React.Fragment>
      ))}
    </Screen>
  );
}

const useStyles = themed(() => ({
  loading: { gap: 12, marginTop: 12 },
  list: { paddingVertical: 4 },
}));
