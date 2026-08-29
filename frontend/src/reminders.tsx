import React, { useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { theme } from './theme';
import { BrandAvatar } from './ui';
import { cancelSubscription, keepSubscription, ReminderItem, snoozeSubscription } from './api';
import { describeError } from './supabase';
import { useAuth } from './auth-context';
import { CancelSheet } from './cancel-sheet';
import { Press } from './motion';
import { fmtMoney } from './currency';

function RemindersSectionInner() {
  const { reminders, refreshSubs } = useAuth();
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  // The subscription whose cancellation sheet is open, if any.
  const [cancelling, setCancelling] = useState<ReminderItem | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  if (!reminders || reminders.length === 0) return null;

  /**
   * Runs one of the row actions and says so when it does not work.
   *
   * Every one of these writes goes through updateSub, which throws on a failed
   * request. There was no catch here, so a tap on "Keep it" with no signal set
   * the spinner, cleared it, and rejected into nothing — LogBox is off in this
   * app, so not even a warning surfaced. The reminder stayed exactly where it
   * was and the button looked broken rather than unlucky.
   *
   * The message replaces the section's subtitle rather than opening a dialog:
   * this is one widget on a dashboard, and it should fail in its own space
   * without taking the screen with it.
   */
  const act = async (item: ReminderItem, action: () => Promise<unknown>) => {
    setBusyId(item.id);
    setFailed(null);
    try {
      await action();
      await refreshSubs();
    } catch (e) {
      setFailed(describeError(e, 'That did not go through. Try again.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <View style={styles.badgeCircle}>
          <Ionicons name="alert-circle" size={16} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Heads up — charges coming</Text>
          <Text style={[styles.sub, failed != null && styles.subFailed]}>
            {failed ?? 'Review before you\'re billed. Keep it, or cancel now.'}
          </Text>
        </View>
      </View>

      <Animated.View layout={LinearTransition.duration(240)} style={{ gap: 10 }}>
        {reminders.slice(0, 4).map((r, i) => (
          <Animated.View
            key={r.id}
            entering={FadeInDown.delay(i * 60).duration(360)}
            exiting={FadeOut.duration(220)}
            layout={LinearTransition.duration(240)}
          >
            <ReminderRow item={r} busy={busyId === r.id}
              onKeep={() => act(r, () => keepSubscription(r))}
              // Opens the sheet rather than marking it cancelled outright:
              // only the merchant can stop the charge, and saying "cancelled"
              // before that has happened is the lie that costs people money.
              onCancel={() => setCancelling(r)}
              onSnooze={() => act(r, () => snoozeSubscription(r.id, 3))}
            />
          </Animated.View>
        ))}
      </Animated.View>

      {/* Was plain text: it named a number of charges the user could not then
          go and look at. The calendar is where the rest of them are. */}
      {reminders.length > 4 && (
        <Press
          onPress={() => router.push('/calendar')}
          style={styles.more}
          testID="reminders-see-more"
        >
          <Text style={styles.moreText}>
            + {reminders.length - 4} more coming up soon
          </Text>
          <Ionicons name="chevron-forward" size={14} color={theme.color.inkSoft} />
        </Press>
      )}

      <CancelSheet
        sub={cancelling}
        onClose={() => setCancelling(null)}
        onConfirmCancelled={async () => {
          const item = cancelling;
          setCancelling(null);
          if (item) await act(item, () => cancelSubscription(item.id));
        }}
      />
    </View>
  );
}

/**
 * Memoised because it takes no props and lives on the busiest screen.
 *
 * The dashboard re-renders on its own state — pull-to-refresh, the notification
 * prompt, the usage log landing — and each of those used to re-render this
 * whole section and its rows with it. It reads `reminders` from context itself,
 * so it still updates the moment that changes; what it no longer does is redraw
 * because something unrelated further up moved.
 */
export const RemindersSection = React.memo(RemindersSectionInner);

function ReminderRow({
  item, busy, onKeep, onCancel, onSnooze,
}: {
  item: ReminderItem; busy: boolean;
  onKeep: () => void; onCancel: () => void; onSnooze: () => void;
}) {
  const urgencyColor =
    item.urgency === 'overdue' ? theme.color.error :
    item.urgency === 'today' ? theme.color.brandDeep :
    item.urgency === 'soon' ? theme.color.brandPrimary :
    theme.color.brandSecondary;

  const urgencyLabel =
    item.urgency === 'overdue' ? `${Math.abs(item.days_left)}d overdue` :
    item.days_left === 0 ? 'Today' :
    item.days_left === 1 ? 'Tomorrow' :
    `in ${item.days_left}d`;

  return (
    <View style={styles.row} testID={`reminder-${item.name}`}>
      <View style={styles.rowTop}>
        <BrandAvatar sub={item} size={40} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.rowName} numberOfLines={1}>{item.name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
            <View style={[styles.chip, { backgroundColor: urgencyColor + '18' }]}>
              <View style={[styles.chipDot, { backgroundColor: urgencyColor }]} />
              <Text style={[styles.chipText, { color: urgencyColor }]}>{urgencyLabel}</Text>
            </View>
            <Text style={styles.rowSub} numberOfLines={1}>{fmtMoney(item.amount, item.currency)} · {item.billing_cycle}</Text>
          </View>
        </View>
      </View>
      <View style={styles.actionsRow}>
        {busy ? (
          <View style={styles.busyRow}><ActivityIndicator color={theme.color.brand} size="small" /></View>
        ) : (
          <>
            {/* Press rather than Pressable throughout: these are the most
                consequential taps on Home — one of them ends a subscription —
                and they were the ones with no press response at all. */}
            <Press
              onPress={onCancel}
              style={[styles.actionBtn, styles.cancelBtn]}
              haptic="medium"
              accessibilityLabel={`Cancel ${item.name}`}
              testID={`reminder-cancel-${item.name}`}
            >
              <Ionicons name="close-circle-outline" size={15} color={theme.color.error} />
              <Text style={[styles.actionText, { color: theme.color.error }]}>Cancel it</Text>
            </Press>
            <Press
              onPress={onSnooze}
              style={[styles.actionBtn, styles.snoozeBtn]}
              accessibilityLabel={`Snooze ${item.name} for three days`}
              testID={`reminder-snooze-${item.name}`}
            >
              <Ionicons name="time-outline" size={15} color={theme.color.inkSoft} />
              <Text style={[styles.actionText, { color: theme.color.inkSoft }]}>Snooze 3d</Text>
            </Press>
            <Press
              onPress={onKeep}
              style={{ flex: 1 }}
              haptic="medium"
              accessibilityLabel={`Keep ${item.name}`}
              testID={`reminder-keep-${item.name}`}
            >
              <LinearGradient
                colors={theme.color.coralGradient}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={styles.keepBtn}
              >
                <Ionicons name="checkmark-circle" size={15} color="#FFFFFF" />
                <Text style={styles.keepText}>Keep it</Text>
              </LinearGradient>
            </Press>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 14, marginHorizontal: 20, padding: 18,
    borderRadius: theme.radius.lg, backgroundColor: theme.color.raised,
    ...theme.shadow.md,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 14 },
  badgeCircle: {
    width: 38, height: 38, borderRadius: 13, backgroundColor: theme.color.brandDeep,
    alignItems: 'center', justifyContent: 'center',
  },
  title: { ...theme.type.bodyStrong, color: theme.color.ink },
  subFailed: { color: theme.color.error },
  sub: { ...theme.type.caption, color: theme.color.inkSoft, marginTop: 1 },
  row: {
    borderRadius: theme.radius.md, backgroundColor: theme.color.surfaceSecondary, padding: 12,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center' },
  rowName: { color: theme.color.ink, fontSize: 15, fontWeight: '700' },
  rowSub: { color: theme.color.inkSoft, fontSize: 12, fontWeight: '600' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.radius.pill },
  chipDot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontSize: 11, fontWeight: '700' },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  // 44 tall, not 34. Three buttons sat side by side on a phone, one of them
  // destructive, at a size that made hitting the wrong one plausible.
  actionBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    paddingHorizontal: 12, minHeight: 44, borderRadius: theme.radius.pill,
    backgroundColor: theme.color.raised,
  },
  cancelBtn: { backgroundColor: theme.color.errorTint },
  snoozeBtn: { backgroundColor: theme.color.raised },
  actionText: { fontSize: 12, fontWeight: '700' },
  keepBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    minHeight: 44, borderRadius: theme.radius.pill,
  },
  keepText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  busyRow: { paddingVertical: 8, flex: 1, alignItems: 'center' },
  more: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    minHeight: 44, marginTop: 4,
  },
  moreText: { color: theme.color.inkSoft, fontSize: 12, textAlign: 'center', fontWeight: '600' },
});
