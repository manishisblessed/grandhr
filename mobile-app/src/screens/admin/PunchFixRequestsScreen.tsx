import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Skeleton from '../../components/common/Skeleton';
import EmptyState from '../../components/common/EmptyState';
import Button from '../../components/common/Button';
import { useToast } from '../../components/common/Toast';
import { AttendanceService } from '../../services/attendance.service';
import { useAuthStore } from '../../store/useAuthStore';
import { FontSize, Spacing, BorderRadius, Gradients, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatDate, formatTime, getInitials, toLocalIsoDate } from '../../utils/formatters';
import { Haptic } from '../../utils/haptics';
import { PunchFix, PunchFixStatus } from '../../types';

type Filter = PunchFixStatus | 'ALL';

const FILTERS: { label: string; value: Filter }[] = [
  { label: 'Pending', value: 'PENDING' },
  { label: 'All', value: 'ALL' },
  { label: 'Approved', value: 'APPROVED' },
  { label: 'Rejected', value: 'REJECTED' },
];

const nameOf = (f: PunchFix) =>
  f.employee ? `${f.employee.firstName} ${f.employee.lastName}` : 'Employee';

/** 'In 9:30 am · Out 6:30 pm (next day)' for a pair of optional instants. */
function describeTimes(day: string, clockIn?: string | null, clockOut?: string | null): string {
  const dayIso = toLocalIsoDate(new Date(day));
  const parts: string[] = [];
  if (clockIn) parts.push(`In ${formatTime(clockIn)}`);
  if (clockOut) {
    const nextDay = toLocalIsoDate(new Date(clockOut)) !== dayIso;
    parts.push(`Out ${formatTime(clockOut)}${nextDay ? ' (next day)' : ''}`);
  }
  return parts.length ? parts.join(' · ') : '—';
}

/**
 * HR / manager queue for attendance regularization ("punch fix") requests.
 * Approving applies the corrected times to that day's attendance.
 */
export default function PunchFixRequestsScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const toast = useToast();
  const [all, setAll] = useState<PunchFix[]>([]);
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PunchFix | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const myEmployeeId = useAuthStore((s) => s.user?.employee?.id) ?? null;
  const role = useAuthStore((s) => s.user?.role);
  // Mirrors the server: HR and managers can't decide their own requests.
  const canDecideOwn = role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN';
  const isMine = (f: PunchFix) =>
    !!myEmployeeId && (f.employeeId || f.employee?.id) === myEmployeeId;

  const load = useCallback(async () => {
    try {
      const res = await AttendanceService.getPunchFixes('ALL');
      setAll(Array.isArray(res.data?.requests) ? res.data.requests : []);
    } catch {
      // keep the last list
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const statusColor: Record<PunchFixStatus, string> = {
    PENDING: Colors.warning,
    APPROVED: Colors.success,
    REJECTED: Colors.error,
  };
  const count = (s: PunchFixStatus) => all.filter((f) => f.status === s).length;
  const visible = filter === 'ALL' ? all : all.filter((f) => f.status === filter);

  const approve = (f: PunchFix) => {
    Alert.alert(
      'Approve punch fix?',
      `${nameOf(f)}'s attendance for ${formatDate(f.date)} will be updated to the requested times.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          onPress: async () => {
            setBusyId(f.id);
            try {
              await AttendanceService.decidePunchFix(f.id, 'APPROVE');
              Haptic.success();
              toast.success('Approved. Attendance updated.');
              load();
            } catch (e: any) {
              Haptic.error();
              toast.error(e?.response?.data?.message || 'Could not approve the request');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const openReject = (f: PunchFix) => {
    setRejecting(f);
    setRejectReason('');
    setRejectError('');
  };

  const submitReject = async () => {
    if (!rejecting) return;
    if (rejectReason.trim().length < 3) {
      Haptic.warning();
      setRejectError('Tell the employee why, so they can fix it.');
      return;
    }
    setBusyId(rejecting.id);
    try {
      await AttendanceService.decidePunchFix(rejecting.id, 'REJECT', rejectReason.trim());
      Haptic.success();
      setRejecting(null);
      toast.success('Rejected. The employee has been notified.');
      load();
    } catch (e: any) {
      Haptic.error();
      setRejectError(e?.response?.data?.message || 'Could not reject the request');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={Colors.primary}
          />
        }
      >
        <LinearGradient
          colors={Gradients.emeraldTeal}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.heroEyebrow}>ATTENDANCE</Text>
          <Text style={styles.heroTitle}>Punch-fix requests</Text>
          <Text style={styles.heroSub}>
            {/* The server sends a manager only their direct reports' requests. */}
            {role === 'MANAGER' ? 'From people who report to you. ' : ''}
            Approving applies the corrected times to that day's attendance.
          </Text>
          <View style={styles.heroStats}>
            {(['PENDING', 'APPROVED', 'REJECTED'] as PunchFixStatus[]).map((s, i) => (
              <React.Fragment key={s}>
                {i > 0 ? <View style={styles.heroDivider} /> : null}
                <View style={styles.heroStat}>
                  <Text style={styles.heroStatValue}>{count(s)}</Text>
                  <Text style={styles.heroStatLabel}>
                    {s === 'PENDING' ? 'Pending' : s === 'APPROVED' ? 'Approved' : 'Rejected'}
                  </Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </LinearGradient>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.value;
            const n = f.value === 'ALL' ? all.length : count(f.value);
            return (
              <TouchableOpacity
                key={f.value}
                style={[styles.filterChip, active && styles.filterActive]}
                onPress={() => setFilter(f.value)}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label}</Text>
                <View style={[styles.filterBadge, active && styles.filterBadgeActive]}>
                  <Text style={[styles.filterBadgeText, active && styles.filterBadgeTextActive]}>{n}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={{ gap: Spacing.sm }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={150} radius={BorderRadius.lg} />
            ))}
          </View>
        ) : visible.length === 0 ? (
          <Card>
            <EmptyState
              icon="checkmark-done-outline"
              title={filter === 'PENDING' ? 'No pending fixes' : 'No requests'}
              message={
                filter === 'PENDING'
                  ? 'All caught up. Nothing is waiting for approval.'
                  : 'No punch-fix requests in this filter.'
              }
            />
          </Card>
        ) : (
          <View style={{ gap: Spacing.sm }}>
            {visible.map((f) => {
              const name = nameOf(f);
              const busy = busyId === f.id;
              const mine = isMine(f);
              const decidable = f.status === 'PENDING' && (canDecideOwn || !mine);
              return (
                <Card key={f.id}>
                  <View style={styles.itemHead}>
                    <LinearGradient colors={Gradients.emeraldTeal} style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(name)}</Text>
                    </LinearGradient>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.empName} numberOfLines={1}>
                        {name}
                        {mine ? <Text style={styles.youTag}>  (you)</Text> : null}
                      </Text>
                      <Text style={styles.empMeta} numberOfLines={1}>
                        {f.employee?.employeeId ? `${f.employee.employeeId} · ` : ''}
                        {formatDate(f.date)}
                      </Text>
                    </View>
                    <Badge label={f.status} color={statusColor[f.status]} size="sm" />
                  </View>

                  <View style={styles.timesBox}>
                    <View style={styles.timesRow}>
                      <Text style={styles.timesLabel}>Requested</Text>
                      <Text style={styles.timesValue}>{describeTimes(f.date, f.clockIn, f.clockOut)}</Text>
                    </View>
                    <View style={styles.timesRow}>
                      <Text style={styles.timesLabel}>On record</Text>
                      <Text style={styles.timesMuted}>
                        {f.attendance
                          ? describeTimes(f.date, f.attendance.clockIn, f.attendance.clockOut)
                          : 'No attendance that day'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.reasonText} numberOfLines={3}>
                    “{f.reason}”
                  </Text>
                  {f.status === 'REJECTED' && f.rejectedReason ? (
                    <Text style={styles.rejectedText}>Rejected: {f.rejectedReason}</Text>
                  ) : null}

                  {f.status === 'PENDING' && !decidable && (
                    <View style={styles.ownNote}>
                      <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
                      <Text style={styles.ownNoteText}>
                        Your own request. A company admin will review it.
                      </Text>
                    </View>
                  )}

                  {decidable && (
                    <View style={styles.actions}>
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.rejectBtn]}
                        onPress={() => openReject(f)}
                        disabled={busy}
                      >
                        <Ionicons name="close" size={16} color={Colors.error} />
                        <Text style={[styles.actionBtnText, { color: Colors.error }]}>Reject</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.approveBtn, busy && { opacity: 0.6 }]}
                        onPress={() => approve(f)}
                        disabled={busy}
                      >
                        <Ionicons name="checkmark" size={16} color="#fff" />
                        <Text style={[styles.actionBtnText, { color: '#fff' }]}>
                          {busy ? 'Saving…' : 'Approve'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </Card>
              );
            })}
          </View>
        )}

        <View style={{ height: Spacing.xxxl }} />
      </ScrollView>

      <Modal transparent visible={!!rejecting} animationType="fade" onRequestClose={() => setRejecting(null)}>
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Reject punch fix</Text>
              <TouchableOpacity onPress={() => setRejecting(null)} style={{ padding: 6 }} accessibilityLabel="Close">
                <Ionicons name="close" size={20} color={Colors.text} />
              </TouchableOpacity>
            </View>
            {rejecting ? (
              <Text style={styles.sheetSub}>
                {nameOf(rejecting)} · {formatDate(rejecting.date)}
              </Text>
            ) : null}
            <Text style={styles.inputLabel}>Reason (shared with the employee)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Gate logs show you left at 5:10 PM"
              placeholderTextColor={Colors.textTertiary}
              value={rejectReason}
              onChangeText={setRejectReason}
              maxLength={500}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
            {rejectError ? <Text style={styles.errorText}>{rejectError}</Text> : null}
            <View style={styles.sheetFooter}>
              <Button title="Cancel" variant="outline" onPress={() => setRejecting(null)} style={{ flex: 1 }} />
              <Button
                title="Reject"
                variant="danger"
                onPress={submitReject}
                loading={!!rejecting && busyId === rejecting.id}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.lg },

  hero: { borderRadius: BorderRadius.xl, padding: Spacing.xl },
  heroEyebrow: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 1,
  },
  heroTitle: { color: '#fff', fontSize: FontSize.xl, fontWeight: '800', marginTop: 4 },
  heroSub: { color: 'rgba(255,255,255,0.9)', fontSize: FontSize.sm, marginTop: 4, lineHeight: 19 },
  heroStats: {
    flexDirection: 'row',
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
  },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatValue: { color: '#fff', fontSize: FontSize.xxl, fontWeight: '800' },
  heroStatLabel: { color: 'rgba(255,255,255,0.85)', fontSize: FontSize.xs, marginTop: 2 },
  heroDivider: { width: 1, height: 36, backgroundColor: 'rgba(255,255,255,0.2)' },

  filterRow: { gap: Spacing.sm, paddingVertical: 2 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  filterText: { fontSize: FontSize.sm, color: Colors.text, fontWeight: '600' },
  filterTextActive: { color: '#fff' },
  filterBadge: {
    backgroundColor: Colors.borderLight,
    paddingHorizontal: 6,
    minWidth: 20,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeActive: { backgroundColor: 'rgba(255,255,255,0.25)' },
  filterBadgeText: { fontSize: 10, fontWeight: '700', color: Colors.textSecondary },
  filterBadgeTextActive: { color: '#fff' },

  itemHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.md },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: FontSize.sm },
  empName: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  empMeta: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },
  youTag: { fontSize: FontSize.xs, fontWeight: '600', color: Colors.primary },
  ownNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  ownNoteText: { flex: 1, fontSize: FontSize.xs, color: Colors.textSecondary },

  timesBox: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: 6,
    marginBottom: Spacing.sm,
  },
  timesRow: { flexDirection: 'row', gap: Spacing.md },
  timesLabel: {
    width: 78,
    fontSize: 10,
    color: Colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingTop: 2,
  },
  timesValue: { flex: 1, fontSize: FontSize.sm, color: Colors.text, fontWeight: '600' },
  timesMuted: { flex: 1, fontSize: FontSize.sm, color: Colors.textSecondary },
  reasonText: { fontSize: FontSize.sm, color: Colors.textSecondary, lineHeight: 19 },
  rejectedText: { fontSize: FontSize.xs, color: Colors.error, marginTop: 4 },

  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
  },
  rejectBtn: { backgroundColor: Colors.errorLight, borderWidth: 1, borderColor: Colors.error + '40' },
  approveBtn: { backgroundColor: Colors.success },
  actionBtnText: { fontSize: FontSize.sm, fontWeight: '700' },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.xxl,
    borderTopRightRadius: BorderRadius.xxl,
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: FontSize.lg, fontWeight: '700', color: Colors.text },
  sheetSub: { fontSize: FontSize.sm, color: Colors.textSecondary, marginBottom: Spacing.lg },
  inputLabel: {
    fontSize: 10,
    color: Colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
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
  errorText: { fontSize: FontSize.sm, color: Colors.error, marginTop: Spacing.sm },
  sheetFooter: { flexDirection: 'row', gap: Spacing.md, marginTop: Spacing.lg },
});
