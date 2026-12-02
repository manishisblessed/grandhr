import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRoute } from '@react-navigation/native';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import Skeleton from '../../components/common/Skeleton';
import EmptyState from '../../components/common/EmptyState';
import { useToast } from '../../components/common/Toast';
import { PayrollService } from '../../services/payroll.service';
import { useAuthStore } from '../../store/useAuthStore';
import { FontSize, Spacing, BorderRadius, Gradients, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { Haptic } from '../../utils/haptics';
import { deductionLines, monthLabel, payrollBreakdown } from '../../utils/payroll';
import { Payroll } from '../../types';

type Params = { payrollId?: string; payroll?: Payroll };
type Busy = 'paid' | 'lock' | 'download' | null;

/** Lock / status responses leave out the employee: keep the details we have. */
function mergePayroll(prev: Payroll | null, next: Payroll): Payroll {
  const employee =
    prev?.employee || next.employee
      ? ({ ...prev?.employee, ...next.employee } as Payroll['employee'])
      : undefined;
  return { ...prev, ...next, employee };
}

const dayCount = (n?: number | null) => (n == null ? null : Number(n));

/**
 * One employee's payslip for HR / company admins: the amounts (each counted
 * once), the days behind them, and the actions that finish a month — mark
 * paid (notifies the employee), lock, share the PDF.
 */
export default function PayrollDetailScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const route = useRoute<any>();
  const { payrollId, payroll: initial } = (route.params || {}) as Params;
  const toast = useToast();
  const role = useAuthStore((s) => s.user?.role);
  const canUnlock = role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN';
  const [payroll, setPayroll] = useState<Payroll | null>(initial ?? null);
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState<'missing' | 'failed' | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);

  const id = payrollId || initial?.id;

  const load = useCallback(async () => {
    if (!id) {
      setLoadError('missing');
      setLoading(false);
      return;
    }
    try {
      const res = await PayrollService.getById(id);
      if (res.data?.payroll) setPayroll((prev) => mergePayroll(prev, res.data.payroll));
      setLoadError(null);
    } catch (e: any) {
      const status = e?.response?.status;
      setLoadError(status === 404 || status === 403 ? 'missing' : 'failed');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !payroll) {
    return (
      <View style={[styles.container, styles.content]}>
        <Skeleton height={190} radius={BorderRadius.xl} />
        <Skeleton height={260} radius={BorderRadius.lg} />
        <Skeleton height={120} radius={BorderRadius.lg} />
      </View>
    );
  }

  if (!payroll) {
    return (
      <View style={[styles.container, styles.center]}>
        <EmptyState
          icon={loadError === 'missing' ? 'document-outline' : 'cloud-offline-outline'}
          title={loadError === 'missing' ? 'Payslip not found' : "Couldn't load the payslip"}
          message={
            loadError === 'missing'
              ? 'It may have been removed, or it belongs to another company.'
              : 'Check your connection and try again.'
          }
        />
        {loadError === 'failed' && (
          <Button
            title="Retry"
            variant="outline"
            onPress={() => {
              setLoading(true);
              load();
            }}
          />
        )}
      </View>
    );
  }

  const name =
    `${payroll.employee?.firstName ?? ''} ${payroll.employee?.lastName ?? ''}`.trim() || 'Employee';
  const label = monthLabel(payroll);
  const pay = payrollBreakdown(payroll);
  const lines = deductionLines(pay);
  const isPaid = payroll.status === 'PAID';
  const locked = !!payroll.isLocked;
  const meta = [payroll.employee?.employeeId, payroll.employee?.designation?.name]
    .filter(Boolean)
    .join(' · ');
  const days = [
    { label: 'Days present', value: dayCount(payroll.attendanceDays) },
    { label: 'Leave days', value: dayCount(payroll.leaveDays) },
    { label: 'Unpaid (LOP) days', value: dayCount(payroll.lopDays) },
  ].filter((d) => d.value != null);

  const markPaid = () => {
    Alert.alert(
      'Mark as paid?',
      `${name}'s ${label} payslip will be marked paid. They'll get a notification and an email with the amounts.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark paid',
          onPress: async () => {
            setBusy('paid');
            try {
              const res = await PayrollService.setStatus(payroll.id, 'PAID');
              if (res.data?.payroll) setPayroll((prev) => mergePayroll(prev, res.data.payroll));
              Haptic.success();
              toast.success(res.data?.message || 'Marked as paid');
            } catch (e: any) {
              Haptic.error();
              toast.error(e?.response?.data?.message || 'Could not update the payslip');
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const setLock = (lock: boolean) => {
    const run = async () => {
      setBusy('lock');
      try {
        const res = lock ? await PayrollService.lock(payroll.id) : await PayrollService.unlock(payroll.id);
        if (res.data?.payroll) setPayroll((prev) => mergePayroll(prev, res.data.payroll));
        Haptic.success();
        toast.success(lock ? 'Payslip locked' : 'Payslip unlocked');
      } catch (e: any) {
        Haptic.error();
        toast.error(e?.response?.data?.message || `Could not ${lock ? 'lock' : 'unlock'} the payslip`);
      } finally {
        setBusy(null);
      }
    };
    Alert.alert(
      lock ? 'Lock this payslip?' : 'Unlock this payslip?',
      lock
        ? "A locked payslip can't be edited or recalculated, so later attendance changes won't alter it. Only a company admin can unlock it."
        : 'It can be edited, and Generate payroll will recalculate it, until it is locked again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: lock ? 'Lock' : 'Unlock', onPress: run },
      ],
    );
  };

  const download = async () => {
    if (busy) return;
    setBusy('download');
    try {
      const shared = await PayrollService.downloadPayslipAndShare(
        payroll.id,
        `Payslip_${name}_${monthLabel(payroll, true)}`,
      );
      if (!shared) toast.info("Sharing isn't available on this device.");
    } catch {
      Haptic.error();
      toast.error('Could not download the payslip. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      style={styles.container}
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
        colors={isPaid ? Gradients.emeraldTeal : Gradients.violetIndigo}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <Text style={styles.heroEyebrow}>PAYSLIP · {label.toUpperCase()}</Text>
        <Text style={styles.heroName} numberOfLines={1}>
          {name}
        </Text>
        {meta ? <Text style={styles.heroMeta}>{meta}</Text> : null}
        <Text style={styles.heroLabel}>Net pay</Text>
        <Text style={styles.heroValue}>{formatCurrency(pay.net)}</Text>
        <View style={styles.pillRow}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>{payroll.status}</Text>
          </View>
          {locked && (
            <View style={styles.pill}>
              <Ionicons name="lock-closed" size={11} color="#fff" />
              <Text style={styles.pillText}>LOCKED</Text>
            </View>
          )}
        </View>
      </LinearGradient>

      <Card>
        <Text style={styles.cardTitle}>Pay breakdown</Text>
        {pay.shape === 'gross' ? (
          <>
            <AmountRow label="Gross pay (attendance-adjusted)" value={formatCurrency(pay.gross)} />
            {pay.allowances > 0 && (
              <Text style={styles.hint}>
                Includes allowances of {formatCurrency(pay.allowances)} a month
              </Text>
            )}
          </>
        ) : (
          <>
            <AmountRow label="Basic salary" value={formatCurrency(pay.base)} />
            {pay.allowances > 0 && (
              <AmountRow
                label="Allowances"
                value={`+ ${formatCurrency(pay.allowances)}`}
                color={Colors.success}
              />
            )}
            <AmountRow label="Gross pay" value={formatCurrency(pay.gross)} strong />
          </>
        )}

        <View style={styles.divider} />
        {lines.length === 0 ? (
          <Text style={styles.hint}>No deductions this month.</Text>
        ) : (
          lines.map((line) => (
            <AmountRow
              key={line.label}
              label={line.label}
              value={`- ${formatCurrency(line.amount)}`}
              color={Colors.error}
            />
          ))
        )}
        {pay.totalDeductions > 0 && (
          <AmountRow
            label="Total deductions"
            value={`- ${formatCurrency(pay.totalDeductions)}`}
            color={Colors.error}
            strong
          />
        )}

        <View style={styles.netRow}>
          <Text style={styles.netLabel}>Net pay</Text>
          <Text style={styles.netValue}>{formatCurrency(pay.net)}</Text>
        </View>

        {!pay.balanced && (
          <View style={styles.warnBox}>
            <Ionicons name="warning-outline" size={16} color={Colors.warning} />
            <Text style={styles.warnText}>
              These amounts don't add up to the net pay. They were saved by an older version of
              GrandHR. Generate payroll for {label} again to recalculate
              {locked ? ' (unlock it first)' : ''}.
            </Text>
          </View>
        )}
      </Card>

      {(days.length > 0 || payroll.paidDate || payroll.notes || locked) && (
        <Card>
          <Text style={styles.cardTitle}>Details</Text>
          {days.map((d) => (
            <AmountRow key={d.label} label={d.label} value={String(d.value)} />
          ))}
          {payroll.paidDate ? <AmountRow label="Paid on" value={formatDate(payroll.paidDate)} /> : null}
          {locked && payroll.lockedAt ? (
            <AmountRow label="Locked on" value={formatDate(payroll.lockedAt)} />
          ) : null}
          {payroll.notes ? (
            <View style={styles.notesBox}>
              <Text style={styles.notesLabel}>Notes</Text>
              <Text style={styles.notesText}>{payroll.notes}</Text>
            </View>
          ) : null}
        </Card>
      )}

      <View style={{ gap: Spacing.sm }}>
        {!isPaid &&
          (locked ? (
            <Text style={styles.hintCenter}>Unlock this payslip to change its status.</Text>
          ) : (
            <Button
              title="Mark as paid"
              variant="gradient"
              gradient="emeraldTeal"
              icon={<Ionicons name="checkmark-circle-outline" size={18} color="#fff" />}
              onPress={markPaid}
              loading={busy === 'paid'}
              disabled={!!busy}
              fullWidth
            />
          ))}
        {locked && !canUnlock ? (
          <Text style={styles.hintCenter}>Locked. Only a company admin can unlock it.</Text>
        ) : (
          <Button
            title={locked ? 'Unlock payslip' : 'Lock payslip'}
            variant="outline"
            icon={
              <Ionicons
                name={locked ? 'lock-open-outline' : 'lock-closed-outline'}
                size={18}
                color={Colors.text}
              />
            }
            onPress={() => setLock(!locked)}
            loading={busy === 'lock'}
            disabled={!!busy}
            fullWidth
          />
        )}
        <Button
          title={busy === 'download' ? 'Preparing…' : 'Download payslip (PDF)'}
          variant="outline"
          icon={<Ionicons name="download-outline" size={18} color={Colors.text} />}
          onPress={download}
          loading={busy === 'download'}
          disabled={!!busy}
          fullWidth
        />
      </View>

      <View style={{ height: Spacing.xxxl }} />
    </ScrollView>
  );
}

function AmountRow({
  label,
  value,
  color,
  strong,
}: {
  label: string;
  value: string;
  color?: string;
  strong?: boolean;
}) {
  const rowStyles = useThemedStyles(makeRowStyles);
  return (
    <View style={rowStyles.row}>
      <Text style={[rowStyles.label, strong && rowStyles.strong]}>{label}</Text>
      <Text style={[rowStyles.value, strong && rowStyles.strong, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const makeRowStyles = (Colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingVertical: Spacing.xs + 2,
  },
  label: { flex: 1, fontSize: FontSize.sm, color: Colors.textSecondary },
  value: { fontSize: FontSize.sm, fontWeight: '600', color: Colors.text },
  strong: { fontWeight: '700', color: Colors.text },
});

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.lg },
  center: { alignItems: 'center', justifyContent: 'center', padding: Spacing.xl, gap: Spacing.lg },

  hero: { borderRadius: BorderRadius.xl, padding: Spacing.xl },
  heroEyebrow: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.xs,
    fontWeight: '700',
    letterSpacing: 1,
  },
  heroName: { color: '#fff', fontSize: FontSize.xl, fontWeight: '800', marginTop: Spacing.sm },
  heroMeta: { color: 'rgba(255,255,255,0.85)', fontSize: FontSize.sm, marginTop: 2 },
  heroLabel: { color: 'rgba(255,255,255,0.85)', fontSize: FontSize.xs, marginTop: Spacing.lg },
  heroValue: { color: '#fff', fontSize: FontSize.xxxl, fontWeight: '800', marginTop: 2 },
  pillRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  pillText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },

  cardTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text, marginBottom: Spacing.sm },
  hint: { fontSize: FontSize.xs, color: Colors.textTertiary, marginBottom: Spacing.xs },
  hintCenter: { fontSize: FontSize.sm, color: Colors.textSecondary, textAlign: 'center' },
  divider: { height: 1, backgroundColor: Colors.borderLight, marginVertical: Spacing.sm },
  netRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Spacing.md,
    marginTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  netLabel: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  netValue: { fontSize: FontSize.lg, fontWeight: '800', color: Colors.primary },
  warnBox: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.warningLight,
  },
  warnText: { flex: 1, fontSize: FontSize.xs, color: Colors.text, lineHeight: 17 },
  notesBox: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginTop: Spacing.sm,
  },
  notesLabel: {
    fontSize: 10,
    color: Colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  notesText: { fontSize: FontSize.sm, color: Colors.text, lineHeight: 19 },
});
