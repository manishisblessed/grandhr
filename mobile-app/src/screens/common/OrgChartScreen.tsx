import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  BackHandler,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Button from '../../components/common/Button';
import Skeleton from '../../components/common/Skeleton';
import EmptyState from '../../components/common/EmptyState';
import { OrgService } from '../../services/org.service';
import { useAuthStore } from '../../store/useAuthStore';
import { FontSize, Spacing, BorderRadius, Gradients, ThemeColors } from '../../constants/theme';
import { useColors } from '../../theme/ThemeProvider';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { getInitials, getRoleLabel } from '../../utils/formatters';
import { buildOrgChart, managersAbove } from '../../utils/orgChart';
import { Haptic } from '../../utils/haptics';
import { OrgChartPerson } from '../../types';

export default function OrgChartScreen() {
  const Colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const myId = useAuthStore((s) => s.user?.employee?.id) ?? null;
  const [people, setPeople] = useState<OrgChartPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [history, setHistory] = useState<(string | null)[]>([]);
  const startedOnMe = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await OrgService.getChart();
      setPeople(Array.isArray(res.data?.employees) ? res.data.employees : []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const chart = useMemo(() => buildOrgChart(people), [people]);
  const inChart = !!myId && chart.byId.has(myId);

  useEffect(() => {
    if (startedOnMe.current || people.length === 0) return;
    startedOnMe.current = true;
    if (inChart) setFocusId(myId);
  }, [people, inChart, myId]);

  const focusOn = (id: string | null) => {
    if (id === focusId) return;
    Haptic.selection();
    setHistory((h) => [...h, focusId]);
    setFocusId(id);
    setQuery('');
  };

  // Android back steps back through the drill-down before leaving the screen.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (history.length === 0) return false;
        setFocusId(history[history.length - 1]);
        setHistory((h) => h.slice(0, -1));
        return true;
      });
      return () => sub.remove();
    }, [history]),
  );

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return [];
    return people
      .filter((p) =>
        [p.name, p.designation, p.department, p.employeeId].some(
          (v) => v && v.toLowerCase().includes(q),
        ),
      )
      .slice(0, 50);
  }, [people, q]);

  const focused = focusId ? chart.byId.get(focusId) : undefined;
  const above = focused ? managersAbove(chart, focused.id) : [];
  const manager = above.length ? above[above.length - 1] : undefined;
  const directReports = focused ? chart.reports.get(focused.id) || [] : [];
  const hasLinks = chart.reports.size > 0;

  const renderRow = (p: OrgChartPerson, hint?: string) => {
    const direct = chart.reports.get(p.id)?.length || 0;
    const isMe = p.id === myId;
    return (
      <TouchableOpacity
        key={p.id}
        style={styles.row}
        activeOpacity={0.8}
        onPress={() => focusOn(p.id)}
        accessibilityRole="button"
        accessibilityLabel={`${p.name}${p.designation ? `, ${p.designation}` : ''}`}
      >
        <LinearGradient
          colors={isMe ? Gradients.brand : Gradients.violetIndigoSoft}
          style={styles.avatar}
        >
          <Text style={styles.avatarText}>{getInitials(p.name)}</Text>
        </LinearGradient>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.nameLine}>
            <Text style={styles.name} numberOfLines={1}>
              {p.name}
            </Text>
            {isMe ? <Badge label="You" size="sm" /> : null}
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {hint || [p.designation, p.department].filter(Boolean).join(' · ') || getRoleLabel(p.role)}
          </Text>
        </View>
        {direct > 0 ? (
          <View style={styles.countPill}>
            <Ionicons name="people-outline" size={12} color={Colors.textSecondary} />
            <Text style={styles.countText}>{direct}</Text>
          </View>
        ) : null}
        <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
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
    >
      <View style={styles.search}>
        <Ionicons name="search-outline" size={18} color={Colors.textTertiary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search people, roles, departments"
          placeholderTextColor={Colors.textTertiary}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
          </TouchableOpacity>
        ) : null}
      </View>

      {loading ? (
        <View style={{ gap: Spacing.sm }}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={64} radius={BorderRadius.lg} />
          ))}
        </View>
      ) : failed && people.length === 0 ? (
        <Card>
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn't load the org chart"
            message="Check your connection and try again."
          />
          <Button title="Retry" variant="outline" size="sm" onPress={load} style={{ alignSelf: 'center' }} />
        </Card>
      ) : people.length === 0 ? (
        <Card>
          <EmptyState
            icon="git-network-outline"
            title="No one here yet"
            message="People appear here once HR adds them."
          />
        </Card>
      ) : q ? (
        <Card padding="none">
          {results.length === 0 ? (
            <Text style={styles.noResults}>No one matches "{query.trim()}".</Text>
          ) : (
            results.map((p, i) => (
              <View key={p.id} style={i > 0 ? styles.divider : undefined}>
                {renderRow(p)}
              </View>
            ))
          )}
        </Card>
      ) : focused ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.crumbs}>
            <TouchableOpacity onPress={() => focusOn(null)} style={styles.crumb}>
              <Ionicons name="git-network-outline" size={12} color={Colors.primary} />
              <Text style={styles.crumbText}>Top</Text>
            </TouchableOpacity>
            {above.map((p) => (
              <React.Fragment key={p.id}>
                <Ionicons name="chevron-forward" size={12} color={Colors.textTertiary} />
                <TouchableOpacity onPress={() => focusOn(p.id)} style={styles.crumb}>
                  <Text style={styles.crumbText} numberOfLines={1}>
                    {p.name.split(' ')[0]}
                  </Text>
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </ScrollView>

          {manager ? (
            <View style={{ gap: Spacing.xs }}>
              <Text style={styles.sectionLabel}>Reports to</Text>
              <Card padding="none">{renderRow(manager)}</Card>
            </View>
          ) : null}

          <LinearGradient
            colors={focused.id === myId ? Gradients.brand : Gradients.violetIndigo}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.focusCard}
          >
            <View style={styles.focusAvatar}>
              <Text style={styles.focusInitials}>{getInitials(focused.name)}</Text>
            </View>
            <Text style={styles.focusName}>
              {focused.name}
              {focused.id === myId ? ' (you)' : ''}
            </Text>
            <Text style={styles.focusRole}>
              {focused.designation || getRoleLabel(focused.role)}
            </Text>
            <Text style={styles.focusMeta}>
              {[focused.department, focused.employeeId].filter(Boolean).join(' · ')}
            </Text>
            <View style={styles.focusStats}>
              <View style={styles.focusStat}>
                <Text style={styles.focusStatValue}>{directReports.length}</Text>
                <Text style={styles.focusStatLabel}>direct reports</Text>
              </View>
              <View style={styles.focusDivider} />
              <View style={styles.focusStat}>
                <Text style={styles.focusStatValue}>{chart.teamSize.get(focused.id) || 0}</Text>
                <Text style={styles.focusStatLabel}>in their org</Text>
              </View>
            </View>
          </LinearGradient>

          <Text style={styles.sectionLabel}>
            {directReports.length ? `Direct reports (${directReports.length})` : 'No direct reports'}
          </Text>
          {directReports.length ? (
            <Card padding="none">
              {directReports.map((p, i) => (
                <View key={p.id} style={i > 0 ? styles.divider : undefined}>
                  {renderRow(p)}
                </View>
              ))}
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <View style={styles.topHead}>
            <Text style={styles.sectionLabel}>
              {hasLinks ? 'Top of the organisation' : `Everyone (${people.length})`}
            </Text>
            {inChart ? (
              <TouchableOpacity onPress={() => focusOn(myId)} style={styles.meBtn}>
                <Ionicons name="locate-outline" size={14} color={Colors.primary} />
                <Text style={styles.meText}>Show me</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <Card padding="none">
            {chart.roots.map((p, i) => (
              <View key={p.id} style={i > 0 ? styles.divider : undefined}>
                {renderRow(
                  p,
                  chart.teamSize.get(p.id)
                    ? `${p.designation ? `${p.designation} · ` : ''}${chart.teamSize.get(p.id)} people`
                    : undefined,
                )}
              </View>
            ))}
          </Card>
        </>
      )}

      {!loading && people.length > 0 ? (
        <Text style={styles.footnote}>
          {hasLinks
            ? "Reporting lines come from each person's manager in their profile. Ask HR if something looks wrong."
            : "No reporting lines yet. HR can set each employee's manager to build the chart."}
        </Text>
      ) : null}

      <View style={{ height: Spacing.xxxl }} />
    </ScrollView>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
  },
  searchInput: { flex: 1, paddingVertical: Spacing.md, fontSize: FontSize.md, color: Colors.text },
  noResults: { padding: Spacing.lg, fontSize: FontSize.sm, color: Colors.textSecondary },

  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md },
  divider: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: FontSize.sm },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  name: { flexShrink: 1, fontSize: FontSize.md, fontWeight: '700', color: Colors.text },
  meta: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 2 },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceMuted,
  },
  countText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textSecondary },

  crumbs: { alignItems: 'center', gap: 6, paddingVertical: 2 },
  crumb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.primary + '12',
    maxWidth: 140,
  },
  crumbText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.primary },

  sectionLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  topHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  meBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 },
  meText: { fontSize: FontSize.sm, fontWeight: '600', color: Colors.primary },

  focusCard: { borderRadius: BorderRadius.xl, padding: Spacing.xl, alignItems: 'center' },
  focusAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  focusInitials: { color: '#fff', fontSize: FontSize.xl, fontWeight: '800' },
  focusName: { color: '#fff', fontSize: FontSize.xl, fontWeight: '800', textAlign: 'center' },
  focusRole: { color: 'rgba(255,255,255,0.92)', fontSize: FontSize.md, marginTop: 2, textAlign: 'center' },
  focusMeta: { color: 'rgba(255,255,255,0.8)', fontSize: FontSize.xs, marginTop: 4 },
  focusStats: {
    flexDirection: 'row',
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    alignSelf: 'stretch',
  },
  focusStat: { flex: 1, alignItems: 'center' },
  focusStatValue: { color: '#fff', fontSize: FontSize.xl, fontWeight: '800' },
  focusStatLabel: { color: 'rgba(255,255,255,0.85)', fontSize: FontSize.xs, marginTop: 2 },
  focusDivider: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.2)' },

  footnote: { fontSize: FontSize.xs, color: Colors.textTertiary, lineHeight: 17, textAlign: 'center' },
});
