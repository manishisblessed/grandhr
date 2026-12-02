import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Alert,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Skeleton from '../../components/common/Skeleton';
import EmptyState from '../../components/common/EmptyState';
import Button from '../../components/common/Button';
import { useToast } from '../../components/common/Toast';
import { PayrollService } from '../../services/payroll.service';
import { FontSize, Spacing, BorderRadius, Gradients, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatCurrency, getInitials } from '../../utils/formatters';
import { Haptic } from '../../utils/haptics';
import {
  generateSummary,
  isFutureMonth,
  monthLabel,
  payrollBreakdown,
  payrollStatusTone,
  payrollTotals,
  shiftMonth,
} from '../../utils/payroll';
import { Payroll } from '../../types';

type LoadError = 'forbidden' | 'failed' | null;

const nameOf = (p: Payroll) =>
  `${p.employee?.firstName ?? ''} ${p.employee?.lastName ?? ''}`.trim() || 'Employee';

const currentMonth = () => {
  const now = new Date();
  return { month: now.getMonth() + 1, year: now.getFullYear() };
};

const Separator = () => <View style={{ height: Spacing.sm }} />;

/**
 * HR / company admin: one month's payroll for the whole company. Generate
 * (or recalculate) the month here, then open a payslip to mark it paid, lock
 * it or share the PDF.
 */
export default function PayrollScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<any>();
  const toast = useToast();
  const [period, setPeriod] = useState(currentMonth);
  const [rows, setRows] = useState<Payroll[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<LoadError>(null);
  const [generating, setGenerating] = useState(false);
  const [query, setQuery] = useState('');
  // Only the newest request may write state, so a slow response for the
  // month the user just left can't overwrite the one they're looking at.
  const latest = useRef(0);

  const { month, year } = period;
  const label = monthLabel(period);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const data = await PayrollService.getMonth(month, year);
      if (ticket !== latest.current) return;
      setRows(data);
      setError(null);
    } catch (e: any) {
      if (ticket !== latest.current) return;
      setError(e?.response?.status === 403 ? 'forbidden' : 'failed');
    } finally {
      if (ticket === latest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [month, year]);

  // Runs on focus and again whenever the month changes.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const totals = useMemo(() => payrollTotals(rows), [rows]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...rows].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (!q) return sorted;
    return sorted.filter(
      (p) =>
        nameOf(p).toLowerCase().includes(q) ||
        (p.employee?.employeeId || '').toLowerCase().includes(q),
    );
  }, [rows, query]);

  const nextMonth = shiftMonth(period, 1);
  const canGoNext = !generating && !isFutureMonth(nextMonth);
  const canGoPrev = !generating;

  const goMonth = (delta: number) => {
    const next = shiftMonth(period, delta);
    if (isFutureMonth(next)) return;
    Haptic.selection();
    setPeriod(next);
    setRows([]);
    setError(null);
    setLoading(true);
  };

  const generate = () => {
    Alert.alert(
      `Generate payroll for ${label}?`,
      'Pay is calculated for every active employee from their salary, attendance and approved leave. ' +
        'Payslips already made for this month are recalculated; locked ones are left as they are.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Generate',
          onPress: async () => {
            setGenerating(true);
            try {
              const res = await PayrollService.generate(month, year);
              const skipped = Array.isArray(res.data?.skipped) ? res.data.skipped : [];
              const made = Array.isArray(res.data?.payrolls) ? res.data.payrolls.length : 0;
              const summary = generateSummary(made, skipped);
              if (skipped.length) {
                Haptic.warning();
                toast.warning(summary, 6000);
              } else {
                Haptic.success();
                toast.success(summary);
              }
              await load();
            } catch (e: any) {
              Haptic.error();
              toast.error(e?.response?.data?.message || 'Could not generate payroll');
            } finally {
              setGenerating(false);
            }
          },
        },
      ],
    );
  };

  if (error === 'forbidden') {
    return (
      <View style={[styles.container, styles.center]}>
        <EmptyState
          icon="lock-closed-outline"
          title="Payroll is for HR and admins"
          message="Your role can't see company payroll. Ask your company admin if you need access."
        />
      </View>
    );
  }

  const header = (
    <View style={styles.headerWrap}>
      <LinearGradient
        colors={Gradients.violetIndigo}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <Text style={styles.heroEyebrow}>PAYROLL</Text>
        <View style={styles.monthRow}>
          <TouchableOpacity
            style={[styles.monthBtn, !canGoPrev && styles.monthBtnDisabled]}
            onPress={() => goMonth(-1)}
            disabled={!canGoPrev}
            accessibilityRole="button"
            accessibilityLabel={`Previous month, ${monthLabel(shiftMonth(period, -1))}`}
          >
            <Ionicons name="chevron-back" size={18} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.monthTitle}>{label}</Text>
          <TouchableOpacity
            style={[styles.monthBtn, !canGoNext && styles.monthBtnDisabled]}
            onPress={() => goMonth(1)}
            disabled={!canGoNext}
            accessibilityRole="button"
            accessibilityLabel={`Next month, ${monthLabel(nextMonth)}`}
          >
            <Ionicons name="chevron-forward" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        <Text style={styles.heroValue}>{loading ? '—' : formatCurrency(totals.net)}</Text>
        <Text style={styles.heroSub}>
          {loading
            ? 'Loading…'
            : totals.count === 0
              ? 'Not generated yet'
              : `net pay · ${totals.count} payslip${totals.count === 1 ? '' : 's'}` +
                (totals.locked ? ` · ${totals.locked} locked` : '')}
        </Text>

        <View style={styles.heroStats}>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatValue} numberOfLines={1} adjustsFontSizeToFit>
              {formatCurrency(totals.gross)}
            </Text>
            <Text style={styles.heroStatLabel}>Gross</Text>
          </View>
          <View style={styles.heroDivider} />
          <View style={styles.heroStat}>
            <Text style={styles.heroStatValue} numberOfLines={1} adjustsFontSizeToFit>
              {formatCurrency(totals.deductions)}
            </Text>
            <Text style={styles.heroStatLabel}>Deductions</Text>
          </View>
          <View style={styles.heroDivider} />
          <View style={styles.heroStat}>
            <Text style={styles.heroStatValue}>
              {totals.paid}/{totals.count}
            </Text>
            <Text style={styles.heroStatLabel}>Paid</Text>
          </View>
        </View>

        <Button
          title={generating ? 'Generating…' : `Generate payroll for ${monthLabel(period, true)}`}
          variant="gradient"
          gradient={['#FFFFFF', '#FFFFFF']}
          icon={<Ionicons name="calculator-outline" size={18} color={Colors.primary} />}
          textStyle={{ color: Colors.primary }}
          onPress={generate}
          loading={generating}
          disabled={generating || loading}
          fullWidth
          style={{ marginTop: Spacing.lg }}
        />
      </LinearGradient>

      {error === 'failed' && (
        <Card style={styles.noticeCard}>
          <Ionicons name="cloud-offline-outline" size={20} color={Colors.error} />
          <View style={{ flex: 1 }}>
            <Text style={styles.noticeTitle}>Couldn't load payroll</Text>
            <Text style={styles.noticeText}>
              {rows.length ? 'Showing what was loaded earlier.' : 'Check your connection and try again.'}
            </Text>
          </View>
          <Button
            title="Retry"
            variant="outline"
            size="sm"
            onPress={() => {
              setLoading(true);
              load();
            }}
          />
        </Card>
      )}

      {totals.unbalanced > 0 && (
        <Card style={styles.noticeCard}>
          <Ionicons name="warning-outline" size={20} color={Colors.warning} />
          <View style={{ flex: 1 }}>
            <Text style={styles.noticeTitle}>
              {totals.unbalanced} payslip{totals.unbalanced === 1 ? '' : 's'} don't add up
            </Text>
            <Text style={styles.noticeText}>
              Their amounts were saved by an older version of GrandHR. Generate payroll again to
              recalculate them (unlock any locked ones first).
            </Text>
          </View>
        </Card>
      )}

      {rows.length > 0 && (
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={Colors.textTertiary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search name or employee ID"
            placeholderTextColor={Colors.textTertiary}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel="Search payslips"
          />
          {query ? (
            <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={16} color={Colors.textTertiary} />
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </View>
  );

  const renderItem = ({ item }: { item: Payroll }) => {
    const name = nameOf(item);
    const pay = payrollBreakdown(item);
    const meta = [item.employee?.employeeId, item.employee?.designation?.name].filter(Boolean).join(' · ');
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => navigation.navigate('PayrollDetail', { payrollId: item.id, payroll: item })}
        accessibilityRole="button"
        accessibilityLabel={`${name}, net pay ${formatCurrency(pay.net)}, ${item.status}${
          item.isLocked ? ', locked' : ''
        }`}
      >
        <Card>
          <View style={styles.itemRow}>
            <LinearGradient colors={Gradients.violetIndigoSoft} style={styles.avatar}>
              <Text style={styles.avatarText}>{getInitials(name)}</Text>
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.empName} numberOfLines={1}>
                {name}
              </Text>
              {meta ? (
                <Text style={styles.empMeta} numberOfLines={1}>
                  {meta}
                </Text>
              ) : null}
            </View>
            <View style={styles.itemRight}>
              <Text style={styles.net}>{formatCurrency(pay.net)}</Text>
              <View style={styles.badgeRow}>
                {item.isLocked ? (
                  <Ionicons name="lock-closed" size={12} color={Colors.textTertiary} />
                ) : null}
                <Badge label={item.status} color={Colors[payrollStatusTone(item.status)]} size="sm" />
              </View>
            </View>
          </View>
          {!pay.balanced && (
            <Text style={styles.itemWarn}>Amounts don't add up. Generate payroll again to fix.</Text>
          )}
        </Card>
      </TouchableOpacity>
    );
  };

  const empty = loading ? (
    <View style={{ gap: Spacing.sm }}>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} height={72} radius={BorderRadius.lg} />
      ))}
    </View>
  ) : error ? null : (
    <Card>
      <EmptyState
        icon={query ? 'search-outline' : 'wallet-outline'}
        title={query ? 'No match' : `No payroll for ${label} yet`}
        message={
          query
            ? 'No payslip matches that name or employee ID.'
            : "Generate payroll to calculate this month's pay for every active employee."
        }
      />
    </Card>
  );

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={visible}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ItemSeparatorComponent={Separator}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      ListFooterComponent={<View style={{ height: Spacing.xxxl }} />}
      keyboardShouldPersistTaps="handled"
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
    />
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  center: { alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  content: { padding: Spacing.lg },
  headerWrap: { gap: Spacing.lg, marginBottom: Spacing.lg },

  hero: { borderRadius: BorderRadius.xl, padding: Spacing.xl },
  heroEyebrow: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 1,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
  },
  monthBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthBtnDisabled: { opacity: 0.35 },
  monthTitle: { color: '#fff', fontSize: FontSize.xl, fontWeight: '800' },
  heroValue: {
    color: '#fff',
    fontSize: FontSize.xxxl,
    fontWeight: '800',
    marginTop: Spacing.lg,
    textAlign: 'center',
  },
  heroSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.sm,
    marginTop: 2,
    textAlign: 'center',
  },
  heroStats: {
    flexDirection: 'row',
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
  },
  heroStat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  heroStatValue: { color: '#fff', fontSize: FontSize.md, fontWeight: '800' },
  heroStatLabel: { color: 'rgba(255,255,255,0.85)', fontSize: FontSize.xs, marginTop: 2 },
  heroDivider: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.2)' },

  noticeCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  noticeTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  noticeText: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2, lineHeight: 17 },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
  },
  searchInput: { flex: 1, paddingVertical: Spacing.md, fontSize: FontSize.md, color: Colors.text },

  itemRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: FontSize.sm },
  empName: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  empMeta: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },
  itemRight: { alignItems: 'flex-end', gap: 4 },
  net: { fontSize: FontSize.md, fontWeight: '800', color: Colors.text },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  itemWarn: { fontSize: FontSize.xs, color: Colors.warning, marginTop: Spacing.sm },
});
