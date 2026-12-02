import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Skeleton from '../../components/common/Skeleton';
import EmptyState from '../../components/common/EmptyState';
import { OrgService } from '../../services/org.service';
import { useAuthStore } from '../../store/useAuthStore';
import { ADMIN_ROLES } from '../../constants/config';
import { FontSize, Spacing, BorderRadius, Gradients, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { parseLocalIsoDate, toLocalIsoDate } from '../../utils/formatters';
import { buildHolidayCalendar, HolidayEntry, untilLabel } from '../../utils/holidays';
import { Haptic } from '../../utils/haptics';
import { Holiday } from '../../types';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const longDate = (iso: string) =>
  parseLocalIsoDate(iso).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

export default function HolidaysScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const role = useAuthStore((s) => s.user?.role);
  const isAdmin = !!role && ADMIN_ROLES.includes(role);

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async (y: number) => {
    setError(false);
    try {
      const res = await OrgService.getHolidays(y);
      setHolidays(Array.isArray(res.data?.holidays) ? res.data.holidays : []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    setHolidays([]);
    load(year);
  }, [year, load]);

  const todayIso = toLocalIsoDate(new Date());
  const cal = useMemo(() => buildHolidayCalendar(holidays, year, todayIso), [holidays, year, todayIso]);

  // Last year (for reference) through next year (planning leave).
  const canPrev = year > currentYear - 1;
  const canNext = year < currentYear + 1;
  const switchYear = (delta: number) => {
    Haptic.selection();
    setYear((y) => y + delta);
  };

  const heroTitle = cal.next
    ? cal.next.name
    : cal.entries.length === 0
      ? 'No holidays listed'
      : year < currentYear
        ? `${cal.entries.length} holiday${cal.entries.length === 1 ? '' : 's'}`
        : 'No more holidays this year';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load(year);
          }}
          tintColor={Colors.primary}
        />
      }
    >
      <LinearGradient
        colors={Gradients.amberOrange}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <View style={styles.heroTop}>
          <Text style={styles.heroEyebrow}>
            {cal.next ? (year === currentYear ? 'NEXT HOLIDAY' : `FIRST HOLIDAY OF ${year}`) : `HOLIDAYS ${year}`}
          </Text>
          <View style={styles.yearSwitch}>
            <TouchableOpacity
              onPress={() => switchYear(-1)}
              disabled={!canPrev}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Previous year"
              style={[styles.yearBtn, !canPrev && styles.yearBtnDisabled]}
            >
              <Ionicons name="chevron-back" size={16} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.yearText}>{year}</Text>
            <TouchableOpacity
              onPress={() => switchYear(1)}
              disabled={!canNext}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Next year"
              style={[styles.yearBtn, !canNext && styles.yearBtnDisabled]}
            >
              <Ionicons name="chevron-forward" size={16} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>

        {loading ? (
          <View style={{ gap: Spacing.sm, marginTop: Spacing.md }}>
            <Skeleton width="70%" height={22} />
            <Skeleton width="45%" height={14} />
          </View>
        ) : (
          <>
            <Text style={styles.heroName} numberOfLines={2}>
              {heroTitle}
            </Text>
            {cal.next ? (
              <View style={styles.heroRow}>
                <Text style={styles.heroDate}>{longDate(cal.next.iso)}</Text>
                <View style={styles.heroPill}>
                  <Text style={styles.heroPillText}>{untilLabel(cal.daysUntilNext ?? 0)}</Text>
                </View>
              </View>
            ) : null}
            {cal.entries.length > 0 && year >= currentYear && (
              <Text style={styles.heroMeta}>
                {cal.entries.length} holiday{cal.entries.length === 1 ? '' : 's'} in {year}
                {year === currentYear ? ` · ${cal.remaining} still to come` : ''}
              </Text>
            )}
          </>
        )}
      </LinearGradient>

      {error && (
        <Card style={styles.errorCard}>
          <Text style={styles.errorText}>Couldn't load the holiday list.</Text>
          <Button title="Try again" variant="outline" size="sm" onPress={() => { setLoading(true); load(year); }} />
        </Card>
      )}

      {loading ? (
        <Card padding="none">
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.row, i > 0 && styles.rowDivider]}>
              <Skeleton width={48} height={48} radius={BorderRadius.md} />
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton width="55%" height={14} />
                <Skeleton width="35%" height={11} />
              </View>
            </View>
          ))}
        </Card>
      ) : !error && cal.entries.length === 0 ? (
        <Card>
          <EmptyState
            icon="calendar-outline"
            title={`No holidays for ${year}`}
            message={
              isAdmin
                ? 'Add them in the GrandHR web app under Organization → Holidays.'
                : "Your HR team hasn't published the holiday list for this year yet."
            }
          />
        </Card>
      ) : (
        cal.months.map((m) => (
          <View key={m.month} style={{ gap: Spacing.sm }}>
            <Text style={styles.monthTitle}>{MONTHS[m.month]}</Text>
            <Card padding="none" style={{ overflow: 'hidden' }}>
              {m.entries.map((e, idx) => (
                <HolidayRow key={`${e.id}-${e.iso}`} entry={e} first={idx === 0} />
              ))}
            </Card>
          </View>
        ))
      )}

      <View style={{ height: Spacing.xxxl }} />
    </ScrollView>
  );
}

function HolidayRow({ entry: e, first }: { entry: HolidayEntry; first: boolean }) {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  return (
    <View
      style={[styles.row, !first && styles.rowDivider, e.isPast && styles.past]}
      accessible
      accessibilityLabel={`${e.name}, ${longDate(e.iso)}${e.isPast ? ', past' : ''}`}
    >
      <View style={[styles.dateTile, e.isToday && styles.dateTileToday]}>
        <Text style={[styles.dateDay, e.isToday && styles.dateTextToday]}>{e.day}</Text>
        <Text style={[styles.dateWeekday, e.isToday && styles.dateTextToday]}>
          {WEEKDAYS[e.weekday]}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.name} numberOfLines={2}>
          {e.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {longDate(e.iso)}
          {e.isRecurring ? ' · every year' : ''}
        </Text>
      </View>
      {e.isToday ? (
        <Badge label="Today" color={Colors.success} size="sm" />
      ) : e.isWeekend ? (
        <Badge label="Weekend" variant="outline" size="sm" />
      ) : null}
    </View>
  );
}

const makeStyles = (Colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.lg, gap: Spacing.lg },

    hero: { borderRadius: BorderRadius.xl, padding: Spacing.xl, overflow: 'hidden' },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    heroEyebrow: {
      color: 'rgba(255,255,255,0.85)',
      fontSize: FontSize.xs,
      fontWeight: '700',
      letterSpacing: 0.8,
      flexShrink: 1,
    },
    yearSwitch: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    yearBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.22)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    yearBtnDisabled: { opacity: 0.35 },
    yearText: { color: '#fff', fontWeight: '700', fontSize: FontSize.md, minWidth: 40, textAlign: 'center' },
    heroName: {
      color: '#fff',
      fontSize: FontSize.xxl,
      fontWeight: '800',
      letterSpacing: -0.3,
      marginTop: Spacing.md,
    },
    heroRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs },
    heroDate: { color: 'rgba(255,255,255,0.92)', fontSize: FontSize.sm, fontWeight: '500' },
    heroPill: {
      backgroundColor: 'rgba(255,255,255,0.25)',
      borderRadius: BorderRadius.full,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 2,
    },
    heroPillText: { color: '#fff', fontSize: FontSize.xs, fontWeight: '700' },
    heroMeta: { color: 'rgba(255,255,255,0.85)', fontSize: FontSize.xs, marginTop: Spacing.md },

    errorCard: { gap: Spacing.sm, alignItems: 'flex-start' },
    errorText: { color: Colors.textSecondary, fontSize: FontSize.sm },

    monthTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md },
    rowDivider: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
    past: { opacity: 0.5 },
    dateTile: {
      width: 48,
      height: 48,
      borderRadius: BorderRadius.md,
      backgroundColor: Colors.warning + '18',
      alignItems: 'center',
      justifyContent: 'center',
    },
    dateTileToday: { backgroundColor: Colors.success },
    dateDay: { fontSize: FontSize.lg, fontWeight: '800', color: Colors.text, lineHeight: 22 },
    dateWeekday: { fontSize: 10, fontWeight: '600', color: Colors.textSecondary, textTransform: 'uppercase' },
    dateTextToday: { color: '#fff' },
    name: { fontSize: FontSize.md, fontWeight: '600', color: Colors.text },
    meta: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },
  });
