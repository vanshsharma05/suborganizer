import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { WHOLE_MONTH } from '@/src/budget';
import { CATEGORIES, categoryOf, storedNamesFor, type CategoryId } from '@/src/categories';
import { ShareLine } from '@/src/charts';
import { AmountSheet } from '@/src/keypad';
import { useLedger } from '@/src/ledger';
import { groupBy, monthOf, sum } from '@/src/month';
import { Text } from '@/src/text';
import { themed, useTheme } from '@/src/theme';
import { Card, CategoryIcon, Header, Notice, Row, Screen, SectionTitle } from '@/src/ui';

export default function Budgets() {
  const s = useStyles();
  const { color, dark } = useTheme();
  const { entries, budgets, today, currency, money, convert, saveBudget, removeBudget } = useLedger();
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const { total, spent } = useMemo(() => {
    const own = entries.filter((e) => monthOf(e.on) === monthOf(today));
    return { total: sum(own), spent: new Map(groupBy(own, (e) => e.category).map((g) => [g.key, g.amount])) };
  }, [entries, today]);

  /** A category's limit, also when it was saved under an older name. */
  const limitOf = (key: string): number => {
    const names: string[] = key === WHOLE_MONTH ? [key] : storedNamesFor(key as CategoryId);
    return budgets
      .filter((b) => names.includes(b.category))
      .reduce((n, b) => n + convert(b.amount, b.currency), 0);
  };

  const run = (work: Promise<void>): void => {
    setEditing(null);
    setProblem(null);
    work.catch((e: unknown) => setProblem(e instanceof Error ? e.message : 'Could not save that.'));
  };

  const status = (used: number, limit: number): string =>
    used > limit ? `${money(used - limit)} over ${money(limit)}` : `${money(limit - used)} left of ${money(limit)}`;

  const whole = limitOf(WHOLE_MONTH);

  return (
    <Screen header={<Header title="Budgets" />}>
      {problem && <Notice text={problem} />}
      <Text tone="soft" style={s.intro}>A budget starts again on the 1st of every month.</Text>

      <Card style={[s.list, whole > 0 && s.limited]}>
        <Row
          lead={<View style={s.flag}><Ionicons name="flag" size={22} color={color.accent} /></View>}
          title="Whole month"
          detail={whole > 0 ? status(total, whole) : 'Tap to set a limit'}
          detailTone={whole > 0 && total > whole ? 'bad' : 'muted'}
          right={<Text kind="strong" tabular>{money(total)}</Text>}
          onPress={() => setEditing(WHOLE_MONTH)}
          last
          testID="budget-whole"
        />
        {whole > 0 && <ShareLine share={total / whole} fill={total > whole ? color.bad : color.violet} />}
      </Card>

      <SectionTitle title="By category" />
      <Card style={s.list}>
        {CATEGORIES.map((c, i) => {
          const limit = limitOf(c.id);
          const used = spent.get(c.id) ?? 0;
          return (
            <View key={c.id} style={limit > 0 && s.limited}>
              <Row
                lead={<CategoryIcon category={c.id} />}
                title={c.label}
                detail={limit > 0 ? status(used, limit) : 'No limit'}
                detailTone={limit > 0 && used > limit ? 'bad' : 'muted'}
                right={<Text kind="strong" tabular tone={used > 0 ? 'ink' : 'muted'}>{money(used)}</Text>}
                onPress={() => setEditing(c.id)}
                last={limit > 0 || i === CATEGORIES.length - 1}
                testID={`budget-${c.id}`}
              />
              {limit > 0 && <ShareLine share={used / limit} fill={used > limit ? color.bad : dark ? c.dark : c.light} />}
            </View>
          );
        })}
      </Card>

      <AmountSheet
        open={editing !== null}
        title={editing === WHOLE_MONTH ? 'Budget for the whole month' : `${categoryOf(editing).label} each month`}
        value={editing ? limitOf(editing) : 0}
        currency={currency}
        saveLabel="Set budget"
        onSave={(amount) => run(saveBudget(editing!, amount))}
        onRemove={editing && limitOf(editing) > 0 ? () => run(removeBudget(editing)) : undefined}
        onClose={() => setEditing(null)}
      />
    </Screen>
  );
}

const useStyles = themed((t) => ({
  intro: { marginBottom: 16 },
  flag: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.color.tint,
  },
  list: { paddingVertical: 4 },
  limited: { paddingBottom: 14 },
}));
