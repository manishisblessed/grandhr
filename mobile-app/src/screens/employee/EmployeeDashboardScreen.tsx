import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useToast } from '../../components/common/Toast';
import StatCard from '../../components/dashboard/StatCard';
import QuickAction from '../../components/dashboard/QuickAction';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Skeleton from '../../components/common/Skeleton';
import Sparkline from '../../components/charts/Sparkline';
import { useAuthStore } from '../../store/useAuthStore';
import { DashboardService } from '../../services/dashboard.service';
import { AttendanceService } from '../../services/attendance.service';
import { LeaveService } from '../../services/leave.service';
import { OrgService } from '../../services/org.service';
import {
  FontSize,
  Spacing,
  BorderRadius,
  Gradients,
  ThemeColors,
} from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { LEAVE_STATUS_COLORS } from '../../constants/config';
import {
  getGreeting,
  formatDate,
  formatTime,
  parseLocalIsoDate,
  toLocalIsoDate,
} from '../../utils/formatters';
import { attendanceQuery, isPresent, monthStartIso, onLocalDays } from '../../utils/attendance';
import { leaveTotals, toLeaveBalances } from '../../utils/leave';
import { buildHolidayCalendar, HolidayEntry, untilLabel } from '../../utils/holidays';
import { EmployeeDashboard, Attendance, LeaveBalance } from '../../types';

export default function EmployeeDashboardScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<any>();
  const toast = useToast();
  const { user } = useAuthStore();
  const [dash, setDash] = useState<EmployeeDashboard | null>(null);
  const [monthRecords, setMonthRecords] = useState<Attendance[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<Attendance | null>(
    null,
  );
  const [balances, setBalances] = useState<LeaveBalance[] | null>(null);
  const [nextHoliday, setNextHoliday] = useState<{ entry: HolidayEntry; days: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [clockingIn, setClockingIn] = useState(false);

  const fetchData = useCallback(async () => {
    const todayIso = toLocalIsoDate(new Date());
    const fromIso = monthStartIso();
    const year = new Date().getFullYear();
    // Independent sources: one failing must not blank the others.
    const [dashRes, attRes, balRes, holRes] = await Promise.allSettled([
      DashboardService.getEmployeeStats(),
      AttendanceService.getMyAttendance(attendanceQuery(fromIso, todayIso)),
      LeaveService.getBalance(),
      OrgService.getHolidays(year),
    ]);
    if (dashRes.status === 'fulfilled') setDash(dashRes.value.data);
    if (attRes.status === 'fulfilled') {
      const records = onLocalDays(attRes.value.data?.attendances ?? [], fromIso, todayIso);
      setMonthRecords(records);
      setTodayAttendance(records.find((r) => toLocalIsoDate(new Date(r.date)) === todayIso) ?? null);
    }
    if (balRes.status === 'fulfilled') setBalances(toLeaveBalances(balRes.value.data));
    if (holRes.status === 'fulfilled') {
      const cal = buildHolidayCalendar(holRes.value.data?.holidays ?? [], year, todayIso);
      setNextHoliday(cal.next ? { entry: cal.next, days: cal.daysUntilNext ?? 0 } : null);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  // On focus: clocking in on the Attendance screen must not leave a stale
  // "Clock In" button here.
  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData]),
  );

  const handleClockAction = async () => {
    if (clockingIn) return;
    setClockingIn(true);
    try {
      if (!todayAttendance?.clockIn) {
        const res = await AttendanceService.clockIn();
        if (res.data?.attendance) setTodayAttendance(res.data.attendance);
        toast.success('Clocked in');
      } else if (!todayAttendance?.clockOut) {
        const res = await AttendanceService.clockOut();
        if (res.data?.attendance) setTodayAttendance(res.data.attendance);
        toast.success('Clocked out');
      }
      fetchData();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Could not update attendance');
    } finally {
      setClockingIn(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const firstName = user?.employee?.firstName || user?.name || 'there';
  const empId = user?.employee?.employeeId || '—';
  const presentDays = monthRecords.filter(isPresent).length;
  const recordedDays = monthRecords.length;
  const presentPct = recordedDays > 0 ? (presentDays / recordedDays) * 100 : 0;
  const leave = leaveTotals(balances ?? []);
  const leavePct = leave.entitled > 0 ? Math.min(100, (leave.remaining / leave.entitled) * 100) : 0;
  const upcomingLeaves = dash?.upcomingLeaves ?? [];

  const clockLabel = !todayAttendance?.clockIn
    ? 'Clock In'
    : !todayAttendance?.clockOut
      ? 'Clock Out'
      : 'Completed';

  const clockColor = !todayAttendance?.clockIn
    ? Colors.warning
    : !todayAttendance?.clockOut
      ? Colors.success
      : Colors.info;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={Colors.primary}
        />
      }
    >
      {/* Hero */}
      <LinearGradient
        colors={Gradients.hero}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <Badge
          label={`Hi ${firstName}!`}
          variant="gradient"
          gradient="brand"
          size="sm"
          icon={
            <Ionicons name="sparkles" size={12} color="#fff" />
          }
          style={{ marginBottom: Spacing.md }}
        />
        <Text style={styles.heroTitle}>Welcome to your workplace</Text>
        <Text style={styles.heroSubtitle}>
          Employee ID{' '}
          <Text style={styles.heroId}>{empId}</Text>
          {'  '}— {getGreeting()}. Punch in for the day, view documents, or apply for leave.
        </Text>

        <View style={styles.heroActions}>
          <Button
            title={clockLabel === 'Completed' ? 'Done for today' : clockLabel}
            variant="gradient"
            gradient="brand"
            icon={
              <Ionicons
                name={
                  !todayAttendance?.clockIn
                    ? 'log-in-outline'
                    : !todayAttendance?.clockOut
                      ? 'log-out-outline'
                      : 'checkmark-circle-outline'
                }
                size={16}
                color="#fff"
              />
            }
            onPress={handleClockAction}
            loading={clockingIn}
            disabled={clockLabel === 'Completed'}
          />
          <Button
            title="Apply leave"
            variant="outline"
            icon={
              <Ionicons name="airplane-outline" size={16} color={Colors.text} />
            }
            onPress={() => navigation.navigate('LeaveApply')}
          />
        </View>
      </LinearGradient>

      {/* Today's attendance card */}
      <Card style={styles.clockCard} variant="elevated">
        <View style={styles.clockRow}>
          <View>
            <Text style={styles.clockLabel}>Today's Attendance</Text>
            <Text style={styles.clockDate}>
              {formatDate(new Date().toISOString())}
            </Text>
          </View>
          <Badge label={clockLabel} color={clockColor} />
        </View>
        <View style={styles.clockTimes}>
          <View style={styles.clockTimeItem}>
            <Text style={styles.clockTimeLabel}>Clock In</Text>
            <Text style={styles.clockTimeValue}>
              {todayAttendance?.clockIn
                ? formatTime(todayAttendance.clockIn)
                : '--:--'}
            </Text>
          </View>
          <View style={styles.clockDivider} />
          <View style={styles.clockTimeItem}>
            <Text style={styles.clockTimeLabel}>Clock Out</Text>
            <Text style={styles.clockTimeValue}>
              {todayAttendance?.clockOut
                ? formatTime(todayAttendance.clockOut)
                : '--:--'}
            </Text>
          </View>
        </View>
      </Card>

      {/* Quick stats */}
      <View style={styles.statsRow}>
        {loading ? (
          <>
            <Skeleton height={120} radius={BorderRadius.lg} style={{ flex: 1 }} />
            <Skeleton height={120} radius={BorderRadius.lg} style={{ flex: 1 }} />
          </>
        ) : (
          <>
            <StatCard
              title="Present days"
              value={presentDays}
              subtitle="this month"
              icon="checkmark-circle-outline"
              gradient="emeraldTeal"
              progress={recordedDays > 0 ? presentPct : undefined}
            />
            <StatCard
              title="Leave balance"
              value={balances ? leave.remaining : '—'}
              subtitle={leave.entitled > 0 ? `of ${leave.entitled} days` : 'days left'}
              icon="airplane-outline"
              gradient="amberOrange"
              progress={leave.entitled > 0 ? leavePct : undefined}
            />
          </>
        )}
      </View>

      {/* Next holiday */}
      {nextHoliday && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => navigation.navigate('Holidays')}
          accessibilityRole="button"
          accessibilityLabel={`Next holiday: ${nextHoliday.entry.name}, ${untilLabel(nextHoliday.days)}. Opens the holiday list.`}
        >
          <Card style={styles.holidayCard}>
            <View style={[styles.holidayIcon, { backgroundColor: Colors.warning + '1F' }]}>
              <Ionicons name="sunny" size={20} color={Colors.warning} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.holidayEyebrow}>
                Next holiday · {untilLabel(nextHoliday.days)}
              </Text>
              <Text style={styles.holidayName} numberOfLines={1}>
                {nextHoliday.entry.name}
              </Text>
              <Text style={styles.holidayDate}>
                {parseLocalIsoDate(nextHoliday.entry.iso).toLocaleDateString('en-IN', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Card>
        </TouchableOpacity>
      )}

      {/* Quick links */}
      <Text style={styles.sectionTitle}>Quick actions</Text>
      <View style={styles.quickGrid}>
        <QuickAction
          title="Apply Leave"
          icon="add-circle-outline"
          gradient="violetIndigo"
          onPress={() => navigation.navigate('LeaveApply')}
        />
        <QuickAction
          title="My Leaves"
          icon="list-outline"
          gradient="pinkRose"
          onPress={() => navigation.navigate('LeaveStatus')}
        />
        <QuickAction
          title="Attendance"
          icon="time-outline"
          gradient="emeraldTeal"
          onPress={() => navigation.navigate('Attendance')}
        />
        <QuickAction
          title="Salary Slips"
          icon="wallet-outline"
          gradient="amberOrange"
          onPress={() => navigation.navigate('SalarySlip')}
        />
      </View>
      <View style={styles.quickGrid}>
        <QuickAction
          title="ID Card"
          icon="card-outline"
          gradient="brand"
          onPress={() => navigation.navigate('IdCard')}
        />
        <QuickAction
          title="Documents"
          icon="document-text-outline"
          gradient="cyanSky"
          onPress={() => navigation.navigate('Documents')}
        />
        <QuickAction
          title="HR Bot"
          icon="chatbubble-ellipses-outline"
          gradient="violetIndigoSoft"
          onPress={() => navigation.navigate('Chatbot')}
        />
        <QuickAction
          title="Support"
          icon="headset-outline"
          gradient="redOrange"
          onPress={() => navigation.navigate('Support')}
        />
      </View>
      <View style={styles.quickGrid}>
        <QuickAction
          title="Org Chart"
          icon="git-network-outline"
          gradient="primary"
          onPress={() => navigation.navigate('OrgChart')}
        />
        <QuickAction
          title="Fix Punch"
          icon="construct-outline"
          gradient="emeraldTeal"
          onPress={() => navigation.navigate('Attendance', { openFix: true })}
        />
        <QuickAction
          title="Holidays"
          icon="sunny-outline"
          gradient="amberOrange"
          onPress={() => navigation.navigate('Holidays')}
        />
        <View style={{ flex: 1 }} />
      </View>

      {/* Hours per day this month */}
      {monthRecords.length > 1 && (
        <Card>
          <View style={styles.sectionRow}>
            <View>
              <Text style={styles.sectionTitle}>Your activity</Text>
              <Text style={{ fontSize: 11, color: Colors.textSecondary }}>
                Hours logged each day this month
              </Text>
            </View>
            <Badge
              label={`${presentDays}/${recordedDays} days`}
              color={Colors.success}
              size="sm"
            />
          </View>
          <View style={{ marginTop: Spacing.md, alignItems: 'center' }}>
            <Sparkline
              data={[...monthRecords].reverse().map((a) => a.totalHours || 0)}
              width={300}
              height={64}
              stroke={Colors.primary}
            />
          </View>
        </Card>
      )}

      {/* Upcoming leaves */}
      {upcomingLeaves.length > 0 && (
        <>
          <View style={styles.sectionRow}>
            <Text style={styles.sectionTitle}>Upcoming leaves</Text>
            <TouchableOpacity onPress={() => navigation.navigate('LeaveStatus')}>
              <Text style={styles.viewAll}>View all</Text>
            </TouchableOpacity>
          </View>
          <Card padding="none" style={{ overflow: 'hidden' }}>
            {upcomingLeaves.slice(0, 3).map((leave, idx) => (
              <View
                key={leave.id}
                style={[
                  styles.leaveRow,
                  idx > 0 && {
                    borderTopWidth: 1,
                    borderTopColor: Colors.borderLight,
                  },
                ]}
              >
                <View
                  style={[
                    styles.leaveIcon,
                    { backgroundColor: Colors.primary + '15' },
                  ]}
                >
                  <Ionicons
                    name="airplane-outline"
                    size={18}
                    color={Colors.primary}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.leaveType}>
                    {leave.type.replace(/_/g, ' ').toLowerCase()}
                  </Text>
                  <Text style={styles.leaveDates}>
                    {formatDate(leave.startDate)} – {formatDate(leave.endDate)}
                  </Text>
                </View>
                <Badge
                  label={leave.status}
                  color={LEAVE_STATUS_COLORS[leave.status]}
                  size="sm"
                />
              </View>
            ))}
          </Card>
        </>
      )}

      <View style={{ height: Spacing.xxxl }} />
    </ScrollView>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.lg },

  hero: {
    borderRadius: BorderRadius.xl,
    padding: Spacing.xl,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    overflow: 'hidden',
  },
  heroTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.text,
    letterSpacing: -0.5,
  },
  heroSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: Spacing.xs,
    lineHeight: 20,
  },
  heroId: { fontWeight: '700', color: Colors.text },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },

  clockCard: {},
  clockRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  clockLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.text,
  },
  clockDate: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  clockTimes: { flexDirection: 'row', alignItems: 'center' },
  clockTimeItem: { flex: 1, alignItems: 'center' },
  clockTimeLabel: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  clockTimeValue: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.text,
  },
  clockDivider: {
    width: 1,
    height: 40,
    backgroundColor: Colors.border,
  },

  statsRow: { flexDirection: 'row', gap: Spacing.md },

  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.text,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  viewAll: {
    fontSize: FontSize.sm,
    color: Colors.primary,
    fontWeight: '600',
  },

  holidayCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  holidayIcon: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  holidayEyebrow: { fontSize: FontSize.xs, color: Colors.textSecondary, fontWeight: '600' },
  holidayName: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text, marginTop: 2 },
  holidayDate: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },

  quickGrid: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },

  leaveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
  },
  leaveIcon: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leaveType: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.text,
    textTransform: 'capitalize',
  },
  leaveDates: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
});
