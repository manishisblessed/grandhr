import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FontSize, Spacing, BorderRadius, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { parseLocalIsoDate, toLocalIsoDate } from '../../utils/formatters';

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

interface PanelProps {
  /** Selected date as 'YYYY-MM-DD'; '' opens on the current month. */
  value: string;
  minDate?: string;
  maxDate?: string;
  onSelect: (iso: string) => void;
}

/** Calendar-grid date picker without a modal, for use inside sheets. */
export function DatePickerPanel({ value, minDate, maxDate, onSelect }: PanelProps) {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const [view, setView] = useState<Date>(() => {
    const d = value ? parseLocalIsoDate(value) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const year = view.getFullYear();
  const month = view.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const minTs = minDate ? parseLocalIsoDate(minDate).getTime() : -Infinity;
  const maxTs = maxDate ? parseLocalIsoDate(maxDate).getTime() : Infinity;
  const todayIso = toLocalIsoDate(new Date());
  const canPrev = new Date(year, month, 0).getTime() >= minTs;
  const canNext = new Date(year, month + 1, 1).getTime() <= maxTs;

  const grid: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) grid.push(null);
  for (let i = 1; i <= daysInMonth; i++) grid.push(i);

  return (
    <View>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => setView(new Date(year, month - 1, 1))}
          disabled={!canPrev}
          style={[styles.navBtn, !canPrev && styles.dim]}
          accessibilityLabel="Previous month"
        >
          <Ionicons name="chevron-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>
          {view.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
        </Text>
        <TouchableOpacity
          onPress={() => setView(new Date(year, month + 1, 1))}
          disabled={!canNext}
          style={[styles.navBtn, !canNext && styles.dim]}
          accessibilityLabel="Next month"
        >
          <Ionicons name="chevron-forward" size={20} color={Colors.text} />
        </TouchableOpacity>
      </View>

      <View style={styles.weekRow}>
        {WEEK.map((d, i) => (
          <Text key={i} style={styles.weekDay}>
            {d}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {grid.map((day, i) => {
          if (day === null) return <View key={i} style={styles.dayCell} />;
          const date = new Date(year, month, day);
          const iso = toLocalIsoDate(date);
          const ts = date.getTime();
          const disabled = ts < minTs || ts > maxTs;
          const selected = iso === value;
          return (
            <TouchableOpacity
              key={i}
              style={[styles.dayCell, disabled && styles.dim]}
              disabled={disabled}
              onPress={() => onSelect(iso)}
              accessibilityLabel={date.toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            >
              <View
                style={[
                  styles.dayInner,
                  iso === todayIso && styles.today,
                  selected && styles.selected,
                ]}
              >
                <Text style={[styles.dayText, selected && styles.selectedText]}>{day}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

interface ModalProps {
  visible: boolean;
  initialDate: string;
  minDate?: string;
  maxDate?: string;
  onClose: () => void;
  onSelect: (iso: string) => void;
}

/** Lightweight calendar date picker in a centred modal. Avoids native deps. */
export default function DatePickerModal({
  visible,
  initialDate,
  minDate,
  maxDate,
  onClose,
  onSelect,
}: ModalProps) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          {visible && (
            <DatePickerPanel
              value={initialDate}
              minDate={minDate}
              maxDate={maxDate}
              onSelect={onSelect}
            />
          )}
          <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  navBtn: { padding: Spacing.sm },
  dim: { opacity: 0.3 },
  title: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  weekRow: { flexDirection: 'row', marginBottom: 6 },
  weekDay: {
    flex: 1,
    textAlign: 'center',
    fontSize: FontSize.xs,
    color: Colors.textTertiary,
    fontWeight: '700',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: `${100 / 7}%`,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayInner: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  today: { borderWidth: 1, borderColor: Colors.primary },
  selected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  dayText: { fontSize: FontSize.sm, color: Colors.text, fontWeight: '500' },
  selectedText: { color: '#fff', fontWeight: '700' },
  cancelBtn: {
    marginTop: Spacing.md,
    padding: Spacing.md,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: FontSize.md,
    color: Colors.primary,
    fontWeight: '600',
  },
});
