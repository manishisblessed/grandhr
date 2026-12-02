import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Skeleton from '../../components/common/Skeleton';
import EmptyState from '../../components/common/EmptyState';
import { useToast } from '../../components/common/Toast';
import PunchFixSheet, { PunchFixPrefill } from '../../components/attendance/PunchFixSheet';
import { AttendanceService } from '../../services/attendance.service';
import {
  FontSize,
  Spacing,
  BorderRadius,
  Gradients,
  ThemeColors,
} from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ATTENDANCE_STATUS_COLORS } from '../../constants/config';
import { formatDate, formatTime, formatHours, toLocalIsoDate } from '../../utils/formatters';
import { attendanceQuery, isPresent, monthStartIso, onLocalDays } from '../../utils/attendance';
import { Haptic } from '../../utils/haptics';
import { Attendance, PunchFix, PunchFixStatus } from '../../types';

const FIX_LABELS: Record<PunchFixStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export default function AttendanceScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const toast = useToast();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [fixes, setFixes] = useState<PunchFix[]>([]);
  const [fixOpen, setFixOpen] = useState(false);
  const [fixPrefill, setFixPrefill] = useState<PunchFixPrefill | null>(null);
  const [records, setRecords] = useState<Attendance[]>([]);
  const [today, setToday] = useState<Attendance | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      // This month so far, by local calendar day.
      const todayIso = toLocalIsoDate(new Date());
      const fromIso = monthStartIso();
      const res = await AttendanceService.getMyAttendance(attendanceQuery(fromIso, todayIso));
      const monthRecords = onLocalDays(res.data?.attendances ?? [], fromIso, todayIso);
      setRecords(monthRecords);
      setToday(monthRecords.find((r) => toLocalIsoDate(new Date(r.date)) === todayIso) || null);
    } catch {
      // keep what's on screen
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchFixes = useCallback(async () => {
    try {
      const res = await AttendanceService.getMyPunchFixes();
      setFixes(Array.isArray(res.data?.requests) ? res.data.requests : []);
    } catch {
      // keep the last list
    }
  }, []);

  // On focus, not just mount: arriving from a "punch fix approved" notification
  // while this screen is already in the stack must show the new status.
  useFocusEffect(
    useCallback(() => {
      fetchAll();
      fetchFixes();
    }, [fetchAll, fetchFixes]),
  );

  const openFix = (prefill: PunchFixPrefill | null) => {
    Haptic.light();
    setFixPrefill(prefill);
    setFixOpen(true);
  };

  // Deep link from the dashboard's "Fix punch" shortcut.
  useEffect(() => {
    if (route.params?.openFix) {
      openFix(null);
      navigation.setParams({ openFix: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.openFix]);

  const pendingFixDays = useMemo(
    () =>
      new Set(
        fixes
          .filter((f) => f.status === 'PENDING')
          .map((f) => toLocalIsoDate(new Date(f.date))),
      ),
    [fixes],
  );
  const fixColor: Record<PunchFixStatus, string> = {
    PENDING: Colors.warning,
    APPROVED: Colors.success,
    REJECTED: Colors.error,
  };

  const handleClockIn = async () => {
    if (busy) return;
    Haptic.medium();
    setBusy(true);
    try {
      const res = await AttendanceService.clockIn();
      if (res.data?.attendance) setToday(res.data.attendance);
      Haptic.success();
      toast.success('Clocked in. Have a productive day!');
      fetchAll();
    } catch (e: any) {
      Haptic.error();
      toast.error(e?.response?.data?.message || 'Failed to clock in');
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async () => {
    if (busy) return;
    Haptic.medium();
    setBusy(true);
    try {
      const res = await AttendanceService.clockOut();
      if (res.data?.attendance) setToday(res.data.attendance);
      Haptic.success();
      toast.success('Clocked out. See you tomorrow!');
      fetchAll();
    } catch (e: any) {
      Haptic.error();
      toast.error(e?.response?.data?.message || 'Failed to clock out');
    } finally {
      setBusy(false);
    }
  };

  // Late and half days were still days at work.
  const presentDays = records.filter(isPresent).length;
  const lateDays = records.filter((r) => r.isLate).length;
  const totalHours = records.reduce((s, r) => s + (r.totalHours || 0), 0);

  const timeStr = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const dateStr = now.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            fetchAll();
            fetchFixes();
          }}
          tintColor={Colors.primary}
        />
      }
    >
      {/* Live clock hero */}
      <LinearGradient
        colors={Gradients.brand}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <Text style={styles.heroLabel}>CURRENT TIME</Text>
        <Text style={styles.heroTime}>{timeStr}</Text>
        <Text style={styles.heroDate}>{dateStr}</Text>

        <View style={styles.heroAction}>
          {today?.clockOut ? (
            <View style={styles.completedPill}>
              <Ionicons name="checkmark-circle" size={18} color="#fff" />
              <Text style={styles.completedText}>
                Today complete · {formatHours(today.totalHours || 0)}
              </Text>
            </View>
          ) : today?.clockIn ? (
            <TouchableOpacity
              onPress={handleClockOut}
              activeOpacity={0.85}
              disabled={busy}
              style={[styles.heroBtn, { opacity: busy ? 0.6 : 1 }]}
            >
              <Ionicons name="log-out-outline" size={18} color={Colors.error} />
              <Text style={[styles.heroBtnText, { color: Colors.error }]}>
                Clock Out
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={handleClockIn}
              activeOpacity={0.85}
              disabled={busy}
              style={[styles.heroBtn, { opacity: busy ? 0.6 : 1 }]}
            >
              <Ionicons
                name="log-in-outline"
                size={18}
                color={Colors.success}
              />
              <Text style={[styles.heroBtnText, { color: Colors.success }]}>
                Clock In
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {today && (
          <View style={styles.heroFooter}>
            <View style={styles.heroFooterItem}>
              <Text style={styles.heroFooterLabel}>In</Text>
              <Text style={styles.heroFooterValue}>
                {today.clockIn ? formatTime(today.clockIn) : '--'}
              </Text>
            </View>
            <View style={styles.heroFooterItem}>
              <Text style={styles.heroFooterLabel}>Out</Text>
              <Text style={styles.heroFooterValue}>
                {today.clockOut ? formatTime(today.clockOut) : '--'}
              </Text>
            </View>
            <View style={styles.heroFooterItem}>
              <Text style={styles.heroFooterLabel}>Status</Text>
              <Text style={styles.heroFooterValue}>{today.status}</Text>
            </View>
          </View>
        )}
      </LinearGradient>

      {/* Monthly stats */}
      <View style={styles.statsRow}>
        <View style={[styles.statCard, { borderLeftColor: Colors.success }]}>
          <View style={styles.statTop}>
            <Text style={styles.statLabel}>Days Present</Text>
            <View
              style={[
                styles.statIcon,
                { backgroundColor: Colors.success + '18' },
              ]}
            >
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={Colors.success}
              />
            </View>
          </View>
          <Text style={[styles.statValue, { color: Colors.success }]}>
            {presentDays}
          </Text>
          <Text style={styles.statSub}>this month</Text>
        </View>
        <View style={[styles.statCard, { borderLeftColor: Colors.warning }]}>
          <View style={styles.statTop}>
            <Text style={styles.statLabel}>Late</Text>
            <View
              style={[
                styles.statIcon,
                { backgroundColor: Colors.warning + '18' },
              ]}
            >
              <Ionicons name="time" size={16} color={Colors.warning} />
            </View>
          </View>
          <Text style={[styles.statValue, { color: Colors.warning }]}>
            {lateDays}
          </Text>
          <Text style={styles.statSub}>arrivals</Text>
        </View>
        <View style={[styles.statCard, { borderLeftColor: Colors.info }]}>
          <View style={styles.statTop}>
            <Text style={styles.statLabel}>Hours</Text>
            <View
              style={[styles.statIcon, { backgroundColor: Colors.info + '18' }]}
            >
              <Ionicons name="bar-chart" size={16} color={Colors.info} />
            </View>
          </View>
          <Text style={[styles.statValue, { color: Colors.info }]}>
            {totalHours.toFixed(1)}
          </Text>
          <Text style={styles.statSub}>total</Text>
        </View>
      </View>

      {/* Punch fixes */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => openFix(null)}
        style={styles.fixCard}
        accessibilityRole="button"
      >
        <View style={styles.fixIcon}>
          <Ionicons name="construct-outline" size={18} color={Colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.fixTitle}>Fix a missed punch</Text>
          <Text style={styles.fixDesc}>
            Forgot to clock in or out? Send the correct times to HR.
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
      </TouchableOpacity>

      {fixes.length > 0 && (
        <View style={{ gap: Spacing.sm }}>
          <View style={styles.historyHead}>
            <Text style={styles.sectionTitle}>Your fix requests</Text>
            <Text style={styles.sectionMeta}>{pendingFixDays.size} pending</Text>
          </View>
          {fixes.slice(0, 5).map((f) => (
            <Card key={f.id} padding="md">
              <View style={styles.fixRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.fixDate}>{formatDate(f.date)}</Text>
                  <Text style={styles.hoursText}>
                    {[
                      f.clockIn ? `In ${formatTime(f.clockIn)}` : null,
                      f.clockOut ? `Out ${formatTime(f.clockOut)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {f.status === 'REJECTED' && f.rejectedReason ? (
                    <Text style={styles.fixRejected}>HR: {f.rejectedReason}</Text>
                  ) : null}
                </View>
                <Badge label={FIX_LABELS[f.status] || f.status} color={fixColor[f.status]} size="sm" />
              </View>
            </Card>
          ))}
        </View>
      )}

      {/* History */}
      <View style={styles.historyHead}>
        <Text style={styles.sectionTitle}>Attendance history</Text>
        <Text style={styles.sectionMeta}>
          {records.length} entries{records.length ? ' · tap a day to fix it' : ''}
        </Text>
      </View>

      {loading ? (
        <View style={{ gap: Spacing.sm }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={88} radius={BorderRadius.lg} />
          ))}
        </View>
      ) : records.length === 0 ? (
        <Card>
          <EmptyState
            icon="time-outline"
            title="No attendance records"
            message="Your attendance for this month will appear here"
          />
        </Card>
      ) : (
        <View style={{ gap: Spacing.sm }}>
          {records.map((r) => {
            const statusColor =
              ATTENDANCE_STATUS_COLORS[r.status] || Colors.textTertiary;
            const dayIso = toLocalIsoDate(new Date(r.date));
            return (
              <TouchableOpacity
                key={r.id}
                activeOpacity={0.85}
                onPress={() =>
                  openFix({ date: dayIso, clockIn: r.clockIn, clockOut: r.clockOut })
                }
                accessibilityHint="Request a punch fix for this day"
              >
                <Card padding="none">
                  <View style={styles.row}>
                    <View
                      style={[
                        styles.dateBlock,
                        { backgroundColor: statusColor + '10' },
                      ]}
                    >
                      <Text style={[styles.dateDay, { color: statusColor }]}>
                        {new Date(r.date).getDate()}
                      </Text>
                      <Text style={styles.dateMonth}>
                        {new Date(r.date).toLocaleDateString('en-IN', {
                          month: 'short',
                        })}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.rowTimes}>
                        <Text style={styles.timeText}>
                          <Text style={styles.timeLabel}>In </Text>
                          {r.clockIn ? formatTime(r.clockIn) : '--'}
                        </Text>
                        <Text style={styles.timeText}>
                          <Text style={styles.timeLabel}>Out </Text>
                          {r.clockOut ? formatTime(r.clockOut) : '--'}
                        </Text>
                      </View>
                      <Text style={styles.hoursText}>
                        {r.totalHours
                          ? formatHours(r.totalHours)
                          : 'In progress'}
                        {r.isLate && r.lateMinutes
                          ? ` · Late ${r.lateMinutes}m`
                          : ''}
                      </Text>
                      {pendingFixDays.has(dayIso) ? (
                        <Text style={styles.pendingFix}>Fix pending with HR</Text>
                      ) : null}
                    </View>
                    <Badge
                      label={r.isLate ? 'LATE' : r.status}
                      color={statusColor}
                      size="sm"
                    />
                  </View>
                </Card>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={{ height: Spacing.xxxl }} />

      <PunchFixSheet
        visible={fixOpen}
        prefill={fixPrefill}
        findRecord={(iso) => {
          // Only the current month is loaded; earlier days are unknown here.
          const monthStart = toLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
          if (iso < monthStart) return undefined;
          return records.find((r) => toLocalIsoDate(new Date(r.date)) === iso) ?? null;
        }}
        onClose={() => setFixOpen(false)}
        onSubmitted={fetchFixes}
      />
    </ScrollView>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.lg },

  hero: {
    borderRadius: BorderRadius.xl,
    padding: Spacing.xl,
    alignItems: 'center',
  },
  heroLabel: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: FontSize.xs,
    fontWeight: '600',
    letterSpacing: 1,
  },
  heroTime: {
    color: '#fff',
    fontSize: 44,
    fontWeight: '800',
    marginVertical: 4,
    fontVariant: ['tabular-nums'],
  },
  heroDate: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.sm,
    marginBottom: Spacing.lg,
  },
  heroAction: { marginTop: Spacing.sm },
  heroBtn: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: BorderRadius.full,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  heroBtnText: { fontSize: FontSize.lg, fontWeight: '700' },
  completedPill: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl,
    borderRadius: BorderRadius.full,
  },
  completedText: { color: '#fff', fontWeight: '600', fontSize: FontSize.sm },
  heroFooter: {
    flexDirection: 'row',
    marginTop: Spacing.lg,
    paddingTop: Spacing.lg,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    width: '100%',
  },
  heroFooterItem: { flex: 1, alignItems: 'center' },
  heroFooterLabel: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: FontSize.xs,
  },
  heroFooterValue: {
    color: '#fff',
    fontSize: FontSize.md,
    fontWeight: '700',
    marginTop: 2,
  },

  statsRow: { flexDirection: 'row', gap: Spacing.sm },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    borderLeftWidth: 4,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderTopColor: Colors.borderLight,
    borderRightColor: Colors.borderLight,
    borderBottomColor: Colors.borderLight,
  },
  statTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statLabel: { fontSize: FontSize.xs, color: Colors.textSecondary },
  statIcon: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statValue: { fontSize: FontSize.xl, fontWeight: '800', marginTop: 4 },
  statSub: { fontSize: FontSize.xs, color: Colors.textTertiary },

  historyHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.text,
  },
  sectionMeta: { fontSize: FontSize.xs, color: Colors.textTertiary },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
  },
  dateBlock: {
    width: 52,
    height: 52,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDay: { fontSize: FontSize.lg, fontWeight: '800' },
  dateMonth: {
    fontSize: 9,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  rowTimes: { flexDirection: 'row', gap: Spacing.lg },
  timeLabel: { color: Colors.textTertiary, fontSize: FontSize.xs },
  timeText: {
    fontSize: FontSize.sm,
    color: Colors.text,
    fontWeight: '600',
  },
  hoursText: { fontSize: FontSize.xs, color: Colors.textSecondary },
  pendingFix: { fontSize: FontSize.xs, color: Colors.warning, fontWeight: '600' },

  fixCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    padding: Spacing.lg,
  },
  fixIcon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  fixDesc: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },
  fixRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  fixDate: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.text },
  fixRejected: { fontSize: FontSize.xs, color: Colors.error, marginTop: 2 },
});
