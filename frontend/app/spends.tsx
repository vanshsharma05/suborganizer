import { useRouter } from 'expo-router';
import React, { useDeferredValue, useMemo, useState } from 'react';
import { RefreshControl, SectionList, useWindowDimensions, View } from 'react-native';
import { categoryOf } from '@/src/categories';
import { EntryRow } from '@/src/entry-row';
import { Panel } from '@/src/glow';
import { dayLabel, monthName } from '@/src/labels';
import { useLedger } from '@/src/ledger';
import { groupBy, monthOf, sum, type Entry } from '@/src/month';
import { MonthSwitch, useOldestMonth } from '@/src/month-switch';
import { BigAmount, Skeleton } from '@/src/motion';
import { methodIcon } from '@/src/payment-methods';
import { Paywall } from '@/src/paywall';
import { plainName } from '@/src/services';
import { Text } from '@/src/text';
import { GUTTER, radius, themed } from '@/src/theme';
import { Chip, Empty, Header, IconButton, Search, usePull } from '@/src/ui';

/** The chip for payments kept out of the totals. */
const LEFT_OUT = 'Left out';

function matches(e: Entry, words: string): boolean {
  return [e.name, categoryOf(e.category).label, e.method].some((t) => plainName(t).includes(words));
}

export default function Spends() {
  const s = useStyles();
  const router = useRouter();
  const { entries, leftOut, methods, ready, today, currency, money, refresh } = useLedger();
  const { width } = useWindowDimensions();
  const oldest = useOldestMonth();

  const [month, setMonth] = useState(() => monthOf(today));
  const [method, setMethod] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [locked, setLocked] = useState(false);
  const pull = usePull(refresh);
  const words = plainName(useDeferredValue(query));

  const { shown, sections, used } = useMemo(() => {
    // Searching looks through every month, because people rarely know which.
    const wanted = (e: Entry): boolean =>
      words ? monthOf(e.on) >= oldest && matches(e, words) : monthOf(e.on) === month;
    const pool = entries.filter(wanted);
    const aside = leftOut.filter(wanted);
    const list = method === LEFT_OUT ? aside : method ? pool.filter((e) => e.method === method) : pool;
    return {
      shown: list,
      used: [...groupBy(pool, (e) => e.method).map((g) => g.key), ...(aside.length > 0 ? [LEFT_OUT] : [])],
      // Already newest first, and grouping by amount would lose that.
      sections: groupBy(list, (e) => e.on)
        .sort((a, b) => (a.key < b.key ? 1 : -1))
        .map((g) => ({ day: g.key, total: g.amount, data: g.entries })),
    };
  }, [entries, leftOut, words, method, month, oldest]);

  return (
    <View style={s.page}>
      <Header
        title="What you spent"
        right={
          <IconButton
            icon={searching ? 'close' : 'search'}
            label={searching ? 'Close search' : 'Search'}
            onPress={() => {
              setSearching(!searching);
              setQuery('');
            }}
            testID="spends-search"
          />
        }
      />
      <SectionList
        sections={sections}
        keyExtractor={(e) => e.id}
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        stickySectionHeadersEnabled={false}
        initialNumToRender={12}
        refreshControl={<RefreshControl {...pull} />}
        ListHeaderComponent={
          <View style={s.head}>
            {searching
              ? <Search value={query} onChange={setQuery} placeholder="Name, category or card" autoFocus />
              : <MonthSwitch month={month} onChange={setMonth} onLocked={() => setLocked(true)} />}
            {shown.length > 0 && (
              <Panel>
                <Text kind="strong" tone="onPanel" center>
                  {words ? `${shown.length} found` : method === LEFT_OUT ? `Not in your totals for ${monthName(month, today)}` : `Spent in ${monthName(month, today)}`}
                </Text>
                <BigAmount value={sum(shown)} currency={currency} width={width - GUTTER * 2 - 40} most={64} center />
              </Panel>
            )}
            {(used.length > 1 || used[0] === LEFT_OUT || method) && (
              <View style={s.chips}>
                <Chip label="All" selected={method === null} onPress={() => setMethod(null)} />
                {[...new Set(method ? [...used, method] : used)].map((m) => (
                  <Chip
                    key={m}
                    label={m}
                    icon={m === LEFT_OUT ? 'eye-off' : methodIcon(m, methods)}
                    selected={m === method}
                    onPress={() => setMethod(m === method ? null : m)}
                  />
                ))}
              </View>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={s.day}>
            <Text kind="label" tone="soft" style={s.fill}>{dayLabel(section.day, today)}</Text>
            <Text kind="label" tone="soft" tabular>{money(section.total)}</Text>
          </View>
        )}
        renderItem={({ item, index, section }) => {
          const last = index === section.data.length - 1;
          return (
            <View style={[s.item, index === 0 && s.first, last && s.last]}>
              <EntryRow entry={item} last={last} />
            </View>
          );
        }}
        ListEmptyComponent={
          !ready ? (
            <View style={s.loading}>
              <Skeleton height={72} />
              <Skeleton height={72} />
              <Skeleton height={72} />
            </View>
          ) : words ? (
            <Empty icon="search" title="Nothing found" body={`No payment matches “${query.trim()}”.`} />
          ) : (
            <Empty
              icon="wallet"
              title={`Nothing ${method === LEFT_OUT ? 'left out ' : method ? `with ${method} ` : ''}in ${monthName(month, today)}`}
              body="Write down what you spend and it shows up here, day by day."
              action="Add a spend"
              onAction={() => router.push('/add')}
            />
          )
        }
      />
      <Paywall want={locked ? 'history' : null} onClose={() => setLocked(false)} />
    </View>
  );
}

const useStyles = themed((t) => ({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: t.color.page },
  body: { paddingHorizontal: GUTTER, paddingTop: 8, paddingBottom: 48 },
  head: { gap: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  day: { flexDirection: 'row', marginTop: 22, marginBottom: 8, paddingHorizontal: 4 },
  // One card in pieces, so a long day still scrolls row by row.
  item: { backgroundColor: t.color.card, paddingHorizontal: 16 },
  first: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: 4 },
  last: { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, paddingBottom: 4 },
  loading: { gap: 12, marginTop: 24 },
}));
