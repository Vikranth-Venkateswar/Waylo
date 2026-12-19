import React, { useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '../../theme';
import type { Place } from '../../utils/places';
import { Button } from '../ui/Buttons';
import { BottomSheet } from '../ui/Overlays';
import { Text } from '../ui/Text';
import { PlaceField } from './PlaceField';

/**
 * Change where a trip ends, at any point during it. The rider searches for a
 * place (on-device geocoding, see PlaceField) and saves it; `onRemove`, when
 * given, offers "Just record, no destination".
 */
export function DestinationSheet({
  visible,
  onClose,
  current,
  onSave,
  onRemove,
  note,
}: {
  visible: boolean;
  onClose: () => void;
  /** Name of the destination now, shown as context. */
  current?: string;
  onSave: (place: Place) => Promise<void> | void;
  onRemove?: () => Promise<void> | void;
  /** Extra line under the title, e.g. who will be told. */
  note?: string;
}) {
  const t = useTheme();
  const [place, setPlace] = useState<Place | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setPlace(null);
    onClose();
  };
  const run = async (fn: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      setPlace(null);
      onClose();
    } catch {
      // The caller has told the rider what went wrong; keep the sheet open to retry.
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={close} title={current ? 'Change destination' : 'Add destination'} subtitle={current ? `Now heading to ${current}` : undefined} scroll>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 8, gap: 14 }}>
        <PlaceField kind="end" label="New destination" placeholder="Search a place or address" value={place} onChange={setPlace} />
        {note ? (
          <Text variant="caption" color="textSecondary">
            {note}
          </Text>
        ) : null}
        <Button label="Save destination" icon="flag" full disabled={!place} loading={busy} onPress={() => place && void run(() => onSave(place))} />
        {current && onRemove ? <Button label="Remove destination" variant="ghost" full disabled={busy} onPress={() => void run(onRemove)} /> : null}
      </View>
    </BottomSheet>
  );
}
