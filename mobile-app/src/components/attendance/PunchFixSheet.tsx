import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Button from '../common/Button';
import { DatePickerPanel } from '../common/DatePickerModal';
import TimePickerPanel from '../common/TimePickerPanel';
import { useToast } from '../common/Toast';
import { AttendanceService } from '../../services/attendance.service';
import { FontSize, Spacing, BorderRadius, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import {
  formatClockMinutes,
  formatHours,
  parseLocalIsoDate,
  punchFixInstants,
  toLocalIsoDate,
} from '../../utils/formatters';
import { Haptic } from '../../utils/haptics';
import { Attendance } from '../../types';

export interface PunchFixPrefill {
  date: string;
  clockIn?: string | null;
  clockOut?: string | null;
}

interface Props {
  visible: boolean;
  prefill: PunchFixPrefill | null;
  /**
   * Attendance row for a picked day: null when the day has none, undefined
   * when the day is outside what the screen has loaded.
   */
  findRecord?: (isoDate: string) => Attendance | null | undefined;
  onClose: () => void;
  onSubmitted: () => void;
}

type Mode = 'form' | 'date' | 'in' | 'out';

const minutesOf = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
};

/**
 * Bottom sheet where an employee asks HR to correct a missed or wrong punch.
 * Pickers render inside the sheet rather than as nested modals, and errors
 * show inline because app toasts sit underneath an open modal on iOS.
 */
export default function PunchFixSheet({ visible, prefill, findRecord, onClose, onSubmitted }: Props) {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('form');
  const [date, setDate] = useState('');
  const [inMin, setInMin] = useState<number | null>(null);
  const [outMin, setOutMin] = useState<number | null>(null);
  const [recorded, setRecorded] = useState<{ in: number | null; out: number | null } | null>(null);
  const [recordKnown, setRecordKnown] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const applyRecord = (rec: { clockIn?: string | null; clockOut?: string | null } | null | undefined, fillTimes: boolean) => {
    const recIn = rec?.clockIn ? minutesOf(rec.clockIn) : null;
    const recOut = rec?.clockOut ? minutesOf(rec.clockOut) : null;
    setRecorded(rec && (recIn !== null || recOut !== null) ? { in: recIn, out: recOut } : null);
    if (fillTimes) {
      setInMin(recIn);
      setOutMin(recOut);
    }
  };

  // Reset only when the sheet opens: the attendance screen re-renders every
  // second for its live clock, and the form must survive that.
  useEffect(() => {
    if (!visible) return;
    setMode('form');
    setReason('');
    setError('');
    setDate(prefill?.date ?? '');
    setRecordKnown(!!prefill);
    applyRecord(prefill, true);
  }, [visible]);

  const todayIso = toLocalIsoDate(new Date());
  const base = date ? parseLocalIsoDate(date) : null;
  const { clockIn: clockInAt, clockOut: clockOutAt, overnight } = date
    ? punchFixInstants(date, inMin, outMin)
    : { clockIn: null, clockOut: null, overnight: false };
  const durationHours =
    clockInAt && clockOutAt ? (clockOutAt.getTime() - clockInAt.getTime()) / 3_600_000 : null;

  const submit = async () => {
    setError('');
    if (!date || !base) return setError('Pick the day you want to fix.');
    if (inMin === null && outMin === null) return setError('Set the correct clock-in and/or clock-out time.');
    if (inMin !== null && inMin === outMin) return setError('Clock-in and clock-out cannot be the same time.');
    if (recorded && recorded.in === inMin && recorded.out === outMin) {
      return setError('These match what is already recorded. Change a time first.');
    }
    const now = Date.now();
    if ((clockInAt && clockInAt.getTime() > now) || (clockOutAt && clockOutAt.getTime() > now)) {
      return setError("Those times are in the future. Clock in or out normally once they've happened.");
    }
    if (reason.trim().length < 3) return setError('Add a short reason, e.g. "Forgot to punch out".');

    setSubmitting(true);
    try {
      await AttendanceService.requestPunchFix({
        date,
        clockIn: clockInAt?.toISOString(),
        clockOut: clockOutAt?.toISOString(),
        reason: reason.trim(),
      });
      Haptic.success();
      onClose();
      onSubmitted();
      toast.success('Sent to HR for approval');
    } catch (e: any) {
      Haptic.error();
      setError(e?.response?.data?.message || 'Could not send the request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const dateLabel = base
    ? base.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : 'Select date';

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={mode === 'form' ? onClose : () => setMode('form')}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          {mode === 'date' ? (
            <>
              <DatePickerPanel
                value={date}
                maxDate={todayIso}
                onSelect={(d) => {
                  setDate(d);
                  const rec = findRecord?.(d);
                  setRecordKnown(rec !== undefined);
                  applyRecord(rec, inMin === null && outMin === null);
                  setMode('form');
                }}
              />
              <Button title="Back" variant="outline" size="sm" onPress={() => setMode('form')} style={{ marginTop: Spacing.md }} />
            </>
          ) : mode === 'in' || mode === 'out' ? (
            <TimePickerPanel
              title={mode === 'in' ? 'Correct clock-in time' : 'Correct clock-out time'}
              value={mode === 'in' ? inMin : outMin}
              fallback={mode === 'in' ? 9 * 60 : 18 * 60}
              onCancel={() => setMode('form')}
              onClear={() => {
                if (mode === 'in') setInMin(null);
                else setOutMin(null);
                setMode('form');
              }}
              onSelect={(m) => {
                if (mode === 'in') setInMin(m);
                else setOutMin(m);
                setMode('form');
              }}
            />
          ) : (
            <>
              <View style={styles.header}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>Fix a missed punch</Text>
                  <Text style={styles.subtitle}>Send the correct times to HR for approval.</Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="Close">
                  <Ionicons name="close" size={20} color={Colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
                <Text style={styles.label}>Day</Text>
                <TouchableOpacity style={styles.field} onPress={() => setMode('date')} activeOpacity={0.85}>
                  <Ionicons name="calendar-outline" size={16} color={Colors.primary} />
                  <Text style={[styles.fieldValue, !date && styles.placeholder]}>{dateLabel}</Text>
                </TouchableOpacity>

                <View style={styles.timeRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Clock in</Text>
                    <TouchableOpacity style={styles.field} onPress={() => setMode('in')} activeOpacity={0.85}>
                      <Ionicons name="log-in-outline" size={16} color={Colors.success} />
                      <Text style={[styles.fieldValue, inMin === null && styles.placeholder]}>
                        {inMin === null ? 'Not set' : formatClockMinutes(inMin)}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Clock out</Text>
                    <TouchableOpacity style={styles.field} onPress={() => setMode('out')} activeOpacity={0.85}>
                      <Ionicons name="log-out-outline" size={16} color={Colors.error} />
                      <Text style={[styles.fieldValue, outMin === null && styles.placeholder]}>
                        {outMin === null ? 'Not set' : formatClockMinutes(outMin)}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {recorded ? (
                  <Text style={styles.hint}>
                    On record: in {recorded.in === null ? '—' : formatClockMinutes(recorded.in)} · out{' '}
                    {recorded.out === null ? '—' : formatClockMinutes(recorded.out)}
                  </Text>
                ) : date && recordKnown ? (
                  <Text style={styles.hint}>No punches recorded for this day.</Text>
                ) : null}
                {durationHours !== null ? (
                  <Text style={styles.hint}>
                    Total {formatHours(durationHours)}
                    {overnight ? ' · clock-out is the next day' : ''}
                  </Text>
                ) : null}

                <Text style={[styles.label, { marginTop: Spacing.md }]}>Reason</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Forgot to punch out after a client visit"
                  placeholderTextColor={Colors.textTertiary}
                  value={reason}
                  onChangeText={setReason}
                  maxLength={500}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />

                {error ? (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle" size={16} color={Colors.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}
              </ScrollView>

              <Button
                title="Send to HR"
                variant="gradient"
                gradient="brand"
                onPress={submit}
                loading={submitting}
                icon={<Ionicons name="paper-plane" size={16} color="#fff" />}
                fullWidth
                style={{ marginTop: Spacing.md }}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.xxl,
    borderTopRightRadius: BorderRadius.xxl,
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: Spacing.lg,
  },
  title: { fontSize: FontSize.lg, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: FontSize.sm, color: Colors.textSecondary, marginTop: 2 },
  close: { padding: 6 },
  label: {
    fontSize: 10,
    color: Colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surfaceMuted,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  fieldValue: { fontSize: FontSize.md, color: Colors.text, fontWeight: '600' },
  placeholder: { color: Colors.textTertiary, fontWeight: '500' },
  timeRow: { flexDirection: 'row', gap: Spacing.md },
  hint: { fontSize: FontSize.xs, color: Colors.textSecondary, marginBottom: 4 },
  input: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    fontSize: FontSize.md,
    color: Colors.text,
    minHeight: 80,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Colors.errorLight,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.md,
  },
  errorText: { flex: 1, fontSize: FontSize.sm, color: Colors.error, fontWeight: '500' },
});
