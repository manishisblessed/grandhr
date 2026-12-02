import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import EmptyState from '../../components/common/EmptyState';
import { PayrollService } from '../../services/payroll.service';
import { FontSize, Spacing, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { formatCurrency } from '../../utils/formatters';
import { deductionLines, payrollBreakdown } from '../../utils/payroll';
import { Payroll } from '../../types';

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const buildStatusColors = (Colors: ThemeColors): Record<string, string> => ({
  PENDING: Colors.warning,
  DRAFT: Colors.warning,
  PROCESSED: Colors.info,
  PAID: Colors.success,
});

export default function SalarySlipScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const STATUS_COLORS = buildStatusColors(Colors);
  const [payrolls, setPayrolls] = useState<Payroll[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const onDownload = async (item: Payroll) => {
    if (downloadingId) return;
    setDownloadingId(item.id);
    try {
      await PayrollService.downloadPayslipAndShare(
        item.id,
        `Payslip_${MONTHS[item.month - 1]}_${item.year}`,
      );
    } catch {
      Alert.alert('Download failed', 'Could not download the payslip. Please try again.');
    } finally {
      setDownloadingId(null);
    }
  };

  const fetchPayrolls = useCallback(async () => {
    try {
      const res = await PayrollService.getMyPayrolls();
      setPayrolls(Array.isArray(res.data?.payrolls) ? res.data.payrolls : []);
    } catch {
      // silent
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchPayrolls();
  }, [fetchPayrolls]);

  if (loading) return <LoadingSpinner message="Loading salary slips..." />;

  const renderItem = ({ item }: { item: Payroll }) => {
    // Each amount once: generated payslips carry allowances inside gross pay
    // and PF/ESI/PT/TDS inside total deductions.
    const pay = payrollBreakdown(item);
    return (
    <Card style={styles.item}>
      <View style={styles.itemHeader}>
        <Text style={styles.period}>
          {MONTHS[item.month - 1]} {item.year}
        </Text>
        <Badge
          label={item.status}
          color={STATUS_COLORS[item.status] || Colors.textTertiary}
          size="sm"
        />
      </View>

      <View style={styles.breakdown}>
        {pay.shape === 'gross' ? (
          <Row label="Gross pay" value={formatCurrency(pay.gross)} />
        ) : (
          <>
            <Row label="Basic salary" value={formatCurrency(pay.base)} />
            {pay.allowances > 0 && (
              <Row label="Allowances" value={`+ ${formatCurrency(pay.allowances)}`} color={Colors.success} />
            )}
          </>
        )}
        {deductionLines(pay).map((line) => (
          <Row
            key={line.label}
            label={line.label}
            value={`- ${formatCurrency(line.amount)}`}
            color={Colors.error}
          />
        ))}
        {pay.totalDeductions > 0 && (
          <Row
            label="Total deductions"
            value={`- ${formatCurrency(pay.totalDeductions)}`}
            color={Colors.error}
          />
        )}
      </View>

      <View style={styles.netRow}>
        <Text style={styles.netLabel}>Net Salary</Text>
        <Text style={styles.netValue}>{formatCurrency(pay.net)}</Text>
      </View>

      <TouchableOpacity
        style={styles.downloadBtn}
        onPress={() => onDownload(item)}
        disabled={downloadingId === item.id}
        accessibilityRole="button"
        accessibilityLabel={`Download payslip for ${MONTHS[item.month - 1]} ${item.year}`}
      >
        {downloadingId === item.id ? (
          <ActivityIndicator size="small" color={Colors.primary} />
        ) : (
          <Ionicons name="download-outline" size={16} color={Colors.primary} />
        )}
        <Text style={styles.downloadText}>
          {downloadingId === item.id ? 'Preparing…' : 'Download payslip (PDF)'}
        </Text>
      </TouchableOpacity>
    </Card>
    );
  };

  return (
    <FlatList
      style={styles.container}
      data={payrolls}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      contentContainerStyle={styles.list}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            fetchPayrolls();
          }}
        />
      }
      ListEmptyComponent={
        <EmptyState
          icon="wallet-outline"
          title="No Salary Slips"
          message="Your salary slips will appear here once processed"
        />
      }
    />
  );
}

function Row({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  const rowStyles = useThemedStyles(makeRowStyles);
  return (
    <View style={rowStyles.row}>
      <Text style={rowStyles.label}>{label}</Text>
      <Text style={[rowStyles.value, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const makeRowStyles = (Colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs,
  },
  label: { fontSize: FontSize.sm, color: Colors.textSecondary },
  value: { fontSize: FontSize.sm, fontWeight: '500', color: Colors.text },
});

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  list: { padding: Spacing.lg },
  item: { marginBottom: Spacing.md },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  period: { fontSize: FontSize.lg, fontWeight: '600', color: Colors.text },
  breakdown: {
    paddingVertical: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  netRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: Spacing.md,
    marginTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  netLabel: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  netValue: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.primary,
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    marginTop: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  downloadText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },
});
