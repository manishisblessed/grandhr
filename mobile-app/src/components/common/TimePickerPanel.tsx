import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Button from './Button';
import { FontSize, Spacing, BorderRadius, ThemeColors } from '../../constants/theme';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatClockMinutes } from '../../utils/formatters';
import { Haptic } from '../../utils/haptics';

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

interface Props {
  title: string;
  /** Current value in minutes since midnight, or null when unset. */
  value: number | null;
  /** Shown when value is null. */
  fallback: number;
  onSelect: (minutes: number) => void;
  onCancel: () => void;
  /** Offered only when a value is set. */
  onClear?: () => void;
}

/**
 * Tap-to-pick time selector (hour / 5-minute step / AM-PM) that needs no
 * native picker module. An existing off-step minute (e.g. 9:37) is kept
 * unless the user taps a minute chip.
 */
export default function TimePickerPanel({ title, value, fallback, onSelect, onCancel, onClear }: Props) {
  const styles = useThemedStyles(makeStyles);
  const start = value ?? fallback;
  const [h24, setH24] = useState(Math.floor(start / 60) % 24);
  const [minute, setMinute] = useState(start % 60);
  const pm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  const pickHour = (h: number) => {
    Haptic.selection();
    setH24((pm ? 12 : 0) + (h % 12));
  };
  const pickPeriod = (toPm: boolean) => {
    Haptic.selection();
    setH24((toPm ? 12 : 0) + (h24 % 12));
  };

  return (
    <View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.preview}>{formatClockMinutes(h24 * 60 + minute)}</Text>

      <Text style={styles.label}>Hour</Text>
      <View style={styles.grid}>
        {HOURS.map((h) => (
          <Chip key={h} label={String(h)} active={h === h12} onPress={() => pickHour(h)} />
        ))}
      </View>

      <Text style={styles.label}>Minute</Text>
      <View style={styles.grid}>
        {MINUTES.map((m) => (
          <Chip
            key={m}
            label={`:${String(m).padStart(2, '0')}`}
            active={m === minute}
            onPress={() => {
              Haptic.selection();
              setMinute(m);
            }}
          />
        ))}
      </View>

      <View style={styles.segment}>
        {[false, true].map((isPm) => (
          <TouchableOpacity
            key={isPm ? 'pm' : 'am'}
            style={[styles.segmentBtn, pm === isPm && styles.segmentActive]}
            onPress={() => pickPeriod(isPm)}
            accessibilityRole="button"
            accessibilityState={{ selected: pm === isPm }}
          >
            <Text style={[styles.segmentText, pm === isPm && styles.segmentTextActive]}>
              {isPm ? 'PM' : 'AM'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.actions}>
        {onClear && value !== null ? (
          <Button title="Clear" variant="ghost" size="sm" onPress={onClear} />
        ) : null}
        <Button title="Back" variant="outline" size="sm" onPress={onCancel} />
        <Button
          title="Set time"
          variant="gradient"
          gradient="brand"
          size="sm"
          onPress={() => onSelect(h24 * 60 + minute)}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.chipCell}>
      <TouchableOpacity
        style={[styles.chip, active && styles.chipActive]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
      >
        <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  title: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  preview: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.primary,
    textAlign: 'center',
    marginVertical: Spacing.md,
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 10,
    color: Colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: Spacing.md },
  chipCell: { width: `${100 / 6}%`, padding: 3 },
  chip: {
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    backgroundColor: Colors.surface,
  },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: FontSize.sm, color: Colors.text, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  segment: {
    flexDirection: 'row',
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
  },
  segmentBtn: { flex: 1, paddingVertical: Spacing.sm, alignItems: 'center' },
  segmentActive: { backgroundColor: Colors.primary },
  segmentText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.text },
  segmentTextActive: { color: '#fff' },
  actions: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
});
