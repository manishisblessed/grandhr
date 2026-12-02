import React, { useEffect, useState, useCallback } from 'react';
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
import StatCard from '../../components/dashboard/StatCard';
import QuickAction from '../../components/dashboard/QuickAction';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Skeleton from '../../components/common/Skeleton';
import Donut from '../../components/charts/Donut';
import { useAuthStore } from '../../store/useAuthStore';
import { DashboardService } from '../../services/dashboard.service';
import { EmployeeService } from '../../services/employee.service';
import { AttendanceService } from '../../services/attendance.service';
import {
  FontSize,
  Spacing,
  BorderRadius,
  Gradients,
  GradientKey,
  ThemeColors,
} from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatCurrency, getInitials, getRoleLabel } from '../../utils/formatters';
import { AdminDashboard, Employee, UserRole } from '../../types';

/** Roles with payroll permissions on the server (managers don't have them). */
const PAYROLL_ROLES: UserRole[] = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'];

type DashAction = {
  key: string;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  gradient: GradientKey;
  route: string;
  show?: boolean;
};

// Distinct slice colours that read on light and dark themes.
const SLICE_COLORS = ['#8B5CF6', '#6366F1', '#06B6D4', '#F59E0B', '#10B981', '#EC4899'];

/** Department slices for the donut: biggest first, the tail folded into "Other". */
function departmentSlices(stats: AdminDashboard['departmentStats']) {
  const byName = new Map<string, number>();
  for (const d of stats) {
    if (d.count > 0) byName.set(d.name || 'Unassigned', (byName.get(d.name || 'Unassigned') || 0) + d.count);
  }
  const sorted = [...byName.entries()].sort((a, b) => b[1] - a[1]);
  const shown = sorted.length > SLICE_COLORS.length ? sorted.slice(0, SLICE_COLORS.length - 1) : sorted;
  const rest = sorted.slice(shown.length).reduce((sum, [, n]) => sum + n, 0);
  const slices = shown.map(([label, value], i) => ({ label, value, color: SLICE_COLORS[i] }));
  if (rest > 0) slices.push({ label: 'Other', value: rest, color: SLICE_COLORS[SLICE_COLORS.length - 1] });
  return slices;
}

export default function AdminDashboardScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<any>();
  const { user } = useAuthStore();
  const [dash, setDash] = useState<AdminDashboard | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeTotal, setEmployeeTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [empLoading, setEmpLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingFixes, setPendingFixes] = useState(0);

  const fetchPendingFixes = useCallback(() => {
    AttendanceService.getPunchFixes('PENDING')
      .then((res) => setPendingFixes(res.data?.requests?.length ?? 0))
      .catch(() => {});
  }, []);
  useFocusEffect(fetchPendingFixes);

  const fetchData = useCallback(async () => {
    // Independent: a failed employee list must not blank the numbers, and vice versa.
    const [dashRes, empRes] = await Promise.allSettled([
      DashboardService.getAdminStats(),
      EmployeeService.getAll({ page: 1, limit: 6 }),
    ]);
    if (dashRes.status === 'fulfilled' && dashRes.value.data?.stats) {
      setDash(dashRes.value.data);
      setLoadError(false);
    } else {
      setLoadError(true);
    }
    if (empRes.status === 'fulfilled') {
      const payload: any = empRes.value.data;
      const list: Employee[] = Array.isArray(payload)
        ? payload
        : payload?.employees || payload?.data || [];
      setEmployees(list);
      setEmployeeTotal(payload?.pagination?.total ?? null);
    }
    setLoading(false);
    setEmpLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
    fetchPendingFixes();
  };

  const firstName = user?.employee?.firstName || user?.name || 'there';
  const stats = dash?.stats;
  const activeEmployees = stats?.activeEmployees ?? employeeTotal ?? 0;
  const inactiveEmployees = Math.max(0, (stats?.totalEmployees ?? 0) - activeEmployees);
  const presentToday = stats?.todayAttendance ?? 0;
  const presentPct =
    activeEmployees > 0 ? Math.min(100, Math.round((presentToday / activeEmployees) * 100)) : 0;
  const payrollCount = stats?.monthlyPayrolls ?? 0;
  const payrollTotal = stats?.monthlyPayrollTotal;
  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const canPayroll = !!user?.role && PAYROLL_ROLES.includes(user.role);
  // Managers decide leave and punch fixes for their direct reports only; the
  // server sends them teamSize in place of payroll totals.
  const isManager = user?.role === 'MANAGER';
  const teamSize = stats?.teamSize;

  const actions: DashAction[] = [
    {
      key: 'employees',
      title: 'Add employee',
      description: 'Onboard a new team member',
      icon: 'people-outline',
      gradient: 'violetIndigo',
      route: 'AdminEmployees',
    },
    {
      key: 'payroll',
      title: 'Payroll',
      description:
        payrollCount > 0
          ? `${payrollCount} payslip${payrollCount === 1 ? '' : 's'} this month`
          : "Generate this month's pay",
      icon: 'wallet-outline',
      gradient: 'pinkRose',
      route: 'Payroll',
      show: canPayroll,
    },
    {
      key: 'leaves',
      title: 'Approve leaves',
      description: 'Pending approvals queue',
      icon: 'airplane-outline',
      gradient: 'amberOrange',
      route: 'AdminLeaves',
    },
    {
      key: 'fixes',
      title: 'Punch fixes',
      description: pendingFixes > 0 ? `${pendingFixes} waiting for approval` : 'Attendance corrections',
      icon: 'construct-outline',
      gradient: 'cyanSky',
      route: 'PunchFixes',
    },
    {
      key: 'attendance',
      title: 'My attendance',
      description: 'Punch in & your history',
      icon: 'time-outline',
      gradient: 'emeraldTeal',
      route: 'Attendance',
    },
    {
      key: 'my-leave',
      title: 'My leave',
      description: 'Apply & track your own',
      icon: 'calendar-outline',
      gradient: 'redOrange',
      route: 'MyLeaves',
    },
    {
      key: 'org',
      title: 'Org chart',
      description: 'Reporting lines & teams',
      icon: 'git-network-outline',
      gradient: 'violetIndigoSoft',
      route: 'OrgChart',
    },
    {
      key: 'holidays',
      title: 'Holidays',
      description: "This year's holiday list",
      icon: 'sunny-outline',
      gradient: 'amberOrange',
      route: 'Holidays',
    },
    {
      key: 'automation',
      title: 'Automation',
      description: 'Recurring tasks & rules',
      icon: 'flash-outline',
      gradient: 'pinkRose',
      route: 'Automation',
    },
    {
      key: 'notifications',
      title: 'Notifications',
      description: 'Requests & updates',
      icon: 'notifications-outline',
      gradient: 'brand',
      route: 'Notifications',
    },
  ];
  const shownActions = actions.filter((a) => a.show !== false);
  const actionRows: DashAction[][] = [];
  for (let i = 0; i < shownActions.length; i += 2) actionRows.push(shownActions.slice(i, i + 2));

  const payrollCard = (
    <StatCard
      title="Payroll this month"
      value={
        payrollCount === 0
          ? '—'
          : payrollTotal != null
            ? formatCurrency(payrollTotal)
            : String(payrollCount)
      }
      subtitle={
        payrollCount === 0
          ? canPayroll
            ? 'not run yet · tap to run'
            : 'not run yet'
          : payrollTotal != null
            ? `net · ${payrollCount} payslip${payrollCount === 1 ? '' : 's'}`
            : `payslip${payrollCount === 1 ? '' : 's'} generated`
      }
      icon="wallet-outline"
      gradient="pinkRose"
    />
  );

  const teamCard = (
    <StatCard
      title="My team"
      value={teamSize ?? '—'}
      subtitle={
        teamSize == null
          ? 'see the org chart'
          : teamSize === 0
            ? 'no one reports to you yet'
            : teamSize === 1
              ? 'person reports to you'
              : 'people report to you'
      }
      icon="git-network-outline"
      gradient="pinkRose"
    />
  );

  const trend = dash?.attendanceTrend ?? [];
  const hasTrend = trend.some((d) => d.present > 0);
  // Bars are a share of the active headcount, so a full bar = everyone came in.
  const trendScale = Math.max(1, activeEmployees, ...trend.map((d) => d.present));
  const slices = departmentSlices(dash?.departmentStats ?? []);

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
          label={todayLabel}
          variant="gradient"
          gradient="brand"
          size="sm"
          icon={<Ionicons name="sparkles" size={12} color="#fff" />}
          style={{ marginBottom: Spacing.md }}
        />
        <Text style={styles.heroTitle}>Hi {firstName}, welcome back</Text>
        <Text style={styles.heroSubtitle}>
          Your team has{' '}
          <Text style={styles.heroBold}>
            {activeEmployees} active employee{activeEmployees === 1 ? '' : 's'}
          </Text>
          . Here's what's happening across the company.
        </Text>

        <View style={styles.heroActions}>
          <Button
            title="Add employee"
            variant="gradient"
            gradient="brand"
            icon={<Ionicons name="people-outline" size={16} color="#fff" />}
            onPress={() => navigation.navigate('AdminEmployees')}
          />
          <Button
            title="Approve leaves"
            variant="outline"
            icon={
              <Ionicons name="airplane-outline" size={16} color={Colors.text} />
            }
            onPress={() => navigation.navigate('AdminLeaves')}
          />
        </View>
      </LinearGradient>

      {loadError && (
        <Card style={styles.errorCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.errorTitle}>Couldn't load the latest numbers</Text>
            <Text style={styles.cardDescription}>
              {dash ? 'Showing what was loaded earlier.' : 'Check your connection and try again.'}
            </Text>
          </View>
          <Button title="Retry" variant="outline" size="sm" onPress={onRefresh} />
        </Card>
      )}

      {/* KPIs */}
      {loading || (!dash && !loadError) ? (
        <>
          <View style={styles.kpiGrid}>
            <Skeleton height={120} radius={BorderRadius.lg} style={{ flex: 1 }} />
            <Skeleton height={120} radius={BorderRadius.lg} style={{ flex: 1 }} />
          </View>
          <View style={styles.kpiGrid}>
            <Skeleton height={120} radius={BorderRadius.lg} style={{ flex: 1 }} />
            <Skeleton height={120} radius={BorderRadius.lg} style={{ flex: 1 }} />
          </View>
        </>
      ) : dash ? (
        <>
          <View style={styles.kpiGrid}>
            <StatCard
              title="Employees"
              value={activeEmployees}
              subtitle={
                inactiveEmployees > 0
                  ? `active · ${inactiveEmployees} inactive`
                  : activeEmployees > 0
                    ? 'all active'
                    : 'none added yet'
              }
              icon="people-outline"
              gradient="violetIndigo"
            />
            <StatCard
              title="Present today"
              value={presentToday}
              subtitle={activeEmployees > 0 ? `${presentPct}% of active` : 'no one to track yet'}
              progress={activeEmployees > 0 ? presentPct : undefined}
              icon="checkmark-circle-outline"
              gradient="emeraldTeal"
            />
          </View>
          <View style={styles.kpiGrid}>
            <StatCard
              title="Pending leaves"
              value={stats?.pendingLeaves ?? 0}
              subtitle={isManager ? 'from your team' : 'awaiting approval'}
              icon="airplane-outline"
              gradient="amberOrange"
            />
            {canPayroll ? (
              <TouchableOpacity
                style={{ flex: 1 }}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('Payroll')}
                accessibilityRole="button"
                accessibilityLabel="Open payroll"
              >
                {payrollCard}
              </TouchableOpacity>
            ) : isManager ? (
              <TouchableOpacity
                style={{ flex: 1 }}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('OrgChart')}
                accessibilityRole="button"
                accessibilityLabel="Open the org chart"
              >
                {teamCard}
              </TouchableOpacity>
            ) : (
              payrollCard
            )}
          </View>
        </>
      ) : null}

      {/* Attendance, last 7 days (custom bar chart) */}
      {dash && (
        <Card>
          <View style={styles.cardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Attendance this week</Text>
              <Text style={styles.cardDescription}>
                People who clocked in each day
              </Text>
            </View>
            <Badge label="Last 7 days" variant="outline" size="sm" />
          </View>
          {hasTrend ? (
            <View style={styles.chartArea}>
              {trend.map((d, i) => {
                const isToday = i === trend.length - 1;
                const h = d.present > 0 ? Math.max(6, (d.present / trendScale) * 120) : 3;
                return (
                  <View
                    key={d.date ?? `${d.day}-${i}`}
                    style={styles.chartCol}
                    accessible
                    accessibilityLabel={`${isToday ? 'Today' : d.day}: ${d.present} present`}
                  >
                    <Text style={styles.chartValue}>{d.present}</Text>
                    <View style={styles.chartBarTrack}>
                      {d.present > 0 ? (
                        <LinearGradient
                          colors={isToday ? Gradients.emeraldTeal : Gradients.violetIndigo}
                          start={{ x: 0, y: 1 }}
                          end={{ x: 0, y: 0 }}
                          style={[styles.chartBar, { height: h }]}
                        />
                      ) : (
                        <View style={[styles.chartBar, styles.chartBarEmpty, { height: h }]} />
                      )}
                    </View>
                    <Text style={[styles.chartLabel, isToday && styles.chartLabelToday]}>
                      {isToday ? 'Today' : d.day}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <Text style={styles.emptyChart}>No attendance recorded in the last 7 days.</Text>
          )}
        </Card>
      )}

      {/* Workforce mix */}
      {dash && (
        <Card>
          <Text style={styles.cardTitle}>Workforce mix</Text>
          <Text style={styles.cardDescription}>Active employees by department</Text>
          {slices.length > 0 ? (
            <View style={{ marginTop: Spacing.md, alignItems: 'center' }}>
              <Donut
                segments={slices}
                size={170}
                thickness={20}
                centerValue={String(activeEmployees)}
                centerLabel="active"
              />
            </View>
          ) : (
            <Text style={styles.emptyChart}>No active employees yet.</Text>
          )}
        </Card>
      )}

      {/* Quick actions cards */}
      <Text style={styles.sectionTitle}>Quick actions</Text>
      {actionRows.map((row) => (
        <View key={row[0].key} style={styles.actionsCardGrid}>
          {row.map((a) => (
            <QuickAction
              key={a.key}
              variant="card"
              title={a.title}
              description={a.description}
              icon={a.icon}
              gradient={a.gradient}
              onPress={() => navigation.navigate(a.route)}
            />
          ))}
          {/* Keep a lone last card half width. */}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}

      {/* Recent employees */}
      <View style={styles.sectionRow}>
        <View>
          <Text style={styles.sectionTitle}>Recently added</Text>
          <Text style={styles.cardDescription}>Your latest joiners</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('AdminEmployees')}>
          <Text style={styles.viewAll}>View all</Text>
        </TouchableOpacity>
      </View>
      <Card padding="none" style={{ overflow: 'hidden' }}>
        {empLoading ? (
          <View style={{ padding: Spacing.lg, gap: Spacing.md }}>
            {[0, 1, 2, 3].map((i) => (
              <View
                key={i}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: Spacing.md,
                }}
              >
                <Skeleton width={40} height={40} radius={20} />
                <View style={{ flex: 1, gap: 6 }}>
                  <Skeleton width={'40%'} height={12} />
                  <Skeleton width={'60%'} height={10} />
                </View>
              </View>
            ))}
          </View>
        ) : employees.length === 0 ? (
          <View style={styles.emptyWrap}>
            <View style={styles.emptyIcon}>
              <Ionicons name="people-outline" size={20} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No employees yet</Text>
            <Text style={styles.emptyDesc}>
              Add your first team member to get started.
            </Text>
            <Button
              title="Add employee"
              variant="gradient"
              gradient="brand"
              size="sm"
              style={{ marginTop: Spacing.md }}
              onPress={() => navigation.navigate('AdminEmployees')}
            />
          </View>
        ) : (
          employees.map((e, idx) => {
            const fullName =
              `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() ||
              (e as any)?.user?.email ||
              'Unknown';
            const role = (e as any).designation?.name || getRoleLabel((e as any)?.user?.role || 'EMPLOYEE');
            return (
              <View
                key={e.id}
                style={[
                  styles.empRow,
                  idx > 0 && {
                    borderTopWidth: 1,
                    borderTopColor: Colors.borderLight,
                  },
                ]}
              >
                <LinearGradient
                  colors={Gradients.violetIndigoSoft}
                  style={styles.empAvatar}
                >
                  <Text style={styles.empInitials}>
                    {getInitials(fullName)}
                  </Text>
                </LinearGradient>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.empName} numberOfLines={1}>
                    {fullName}
                  </Text>
                  <Text style={styles.empMeta} numberOfLines={1}>
                    {(e as any)?.user?.email || e.email} · {e.employeeId}
                  </Text>
                </View>
                <Badge label={role} variant="outline" size="sm" />
              </View>
            );
          })
        )}
      </Card>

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
  heroBold: { fontWeight: '700', color: Colors.text },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },

  kpiGrid: { flexDirection: 'row', gap: Spacing.md },

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  cardTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.text,
  },
  cardDescription: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  chartArea: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 170,
    paddingTop: Spacing.lg,
  },
  chartCol: { alignItems: 'center', flex: 1, gap: 4 },
  chartValue: {
    fontSize: 9,
    color: Colors.textTertiary,
    fontWeight: '600',
  },
  chartBarTrack: {
    width: '60%',
    height: 130,
    justifyContent: 'flex-end',
  },
  chartBar: {
    width: '100%',
    borderTopLeftRadius: BorderRadius.sm,
    borderTopRightRadius: BorderRadius.sm,
  },
  chartLabel: {
    fontSize: 10,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  chartLabelToday: { color: Colors.text, fontWeight: '700' },
  chartBarEmpty: { backgroundColor: Colors.borderLight },
  emptyChart: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: Spacing.xl,
  },
  errorCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  errorTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },

  deptRow: { gap: 6 },
  deptHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  deptDot: { width: 8, height: 8, borderRadius: 4 },
  deptName: { fontSize: FontSize.sm, color: Colors.textSecondary, flex: 1 },
  deptValue: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.text },
  deptTrack: {
    height: 6,
    backgroundColor: Colors.borderLight,
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
  },
  deptFill: { height: '100%', borderRadius: BorderRadius.full },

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

  actionsCardGrid: { flexDirection: 'row', gap: Spacing.md },

  empRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
  },
  empAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empInitials: {
    color: '#fff',
    fontWeight: '700',
    fontSize: FontSize.sm,
  },
  empName: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.text,
  },
  empMeta: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  emptyWrap: { padding: Spacing.xxl, alignItems: 'center' },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: BorderRadius.lg,
    backgroundColor: Colors.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  emptyTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.text,
  },
  emptyDesc: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
});
