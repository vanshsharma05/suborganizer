/**
 * What happens after "Cancel it".
 *
 * Only the company can stop a payment, so this shows where to do that first and
 * offers to update the list second. Marking it here alone would leave someone
 * believing it was over while the money kept going out.
 */

import React from 'react';
import { Linking, Platform, View } from 'react-native';
import type { Subscription } from './api';
import { cancelGuideFor } from './cancel-guide';
import { Text } from './text';
import { radius, themed } from './theme';
import { Button, Sheet } from './ui';

export function CancelSheet({ sub, onClose, onCancelled }: {
  /** Null keeps the sheet closed. */
  sub: Subscription | null;
  onClose: () => void;
  onCancelled: (sub: Subscription) => void;
}) {
  const s = useStyles();
  const guide = sub ? cancelGuideFor(sub, Platform.OS) : null;
  const store = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

  return (
    <Sheet open={sub !== null} onClose={onClose} title={sub ? `Cancel ${sub.name}` : undefined}>
      {sub && guide && (
        <>
          <View style={s.step}>
            <Text kind="strong">First, stop the payment</Text>
            <Text tone="soft">{guide.steps}</Text>
            {guide.url && (
              <Button
                look="soft"
                icon="open-outline"
                label={guide.generic ? `Open ${store} subscriptions` : 'Open the cancel page'}
                onPress={() => void Linking.openURL(guide.url!).catch(() => {})}
                style={s.open}
              />
            )}
          </View>
          <View style={s.step}>
            <Text kind="strong">Then mark it here</Text>
            <Text tone="soft">We will count the money you keep from today.</Text>
          </View>
          <Button label="I cancelled it" onPress={() => onCancelled(sub)} testID="cancel-done" />
          <Button label="Not yet" look="plain" onPress={onClose} />
        </>
      )}
    </Sheet>
  );
}

const useStyles = themed((t) => ({
  step: { backgroundColor: t.color.sunken, borderRadius: radius.lg, padding: 18, gap: 6 },
  open: { marginTop: 10, backgroundColor: t.color.card },
}));
