import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Landmark, Save, Info } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { Skeleton } from '../../components/ui/skeleton';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../../components/ui/select';
import { QueryError } from '../../components/shared/QueryError';
import { payrollApi } from '../../api/payroll';
import { useAuth } from '../../contexts/AuthContext';

/**
 * India statutory settings (P4): per-company PF / ESI / Professional tax /
 * TDS configuration used by payroll generation. Read-only for HR; only
 * company admins can save.
 */
export default function StatutorySettings() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const canEdit = ['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(user?.role);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['payroll', 'statutory'],
    queryFn: () => payrollApi.statutory(),
  });

  const [cfg, setCfg] = useState(null);
  useEffect(() => {
    if (data?.config && !cfg) setCfg(data.config);
  }, [data, cfg]);

  const save = useMutation({
    mutationFn: () => payrollApi.saveStatutory(cfg),
    onSuccess: (d) => {
      toast.success(d?.message || 'Statutory settings saved');
      qc.invalidateQueries({ queryKey: ['payroll', 'statutory'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to save'),
  });

  if (isLoading || !cfg) {
    return (
      <div className="space-y-4">
        {isError ? <QueryError message="Couldn't load statutory settings." onRetry={refetch} /> : null}
        {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-40 w-full" />)}
      </div>
    );
  }

  const presets = data?.presets;
  const set = (section, key, value) =>
    setCfg((s) => ({ ...s, [section]: { ...s[section], [key]: value } }));

  const pctInput = (section, key, label) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="relative">
        <Input
          type="number"
          step="0.01"
          min="0"
          max="100"
          value={Math.round(cfg[section][key] * 10000) / 100}
          onChange={(e) => set(section, key, Number(e.target.value) / 100)}
          disabled={!canEdit}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
      </div>
    </div>
  );

  const numInput = (section, key, label) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input
        type="number"
        min="0"
        value={cfg[section][key]}
        onChange={(e) => set(section, key, Number(e.target.value) || 0)}
        disabled={!canEdit}
      />
    </div>
  );

  const sectionHeader = (section, title, desc) => (
    <CardHeader className="flex-row items-start justify-between space-y-0 pb-4">
      <div>
        <CardTitle className="text-lg">{title}</CardTitle>
        <CardDescription>{desc}</CardDescription>
      </div>
      <div className="flex items-center gap-2">
        <Label className="text-xs text-muted-foreground">Enabled</Label>
        <Switch
          checked={cfg[section].enabled}
          onCheckedChange={(v) => set(section, 'enabled', v)}
          disabled={!canEdit}
        />
      </div>
    </CardHeader>
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2">
            <Landmark className="size-6 text-primary" /> Statutory settings (India)
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            PF, ESI, professional tax and TDS applied when payroll is generated.
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => save.mutate()} disabled={save.isPending} className="gap-1.5">
            <Save className="size-4" /> {save.isPending ? 'Saving…' : 'Save settings'}
          </Button>
        )}
      </div>

      {!canEdit && (
        <p className="text-sm text-muted-foreground rounded-lg border border-border/60 bg-muted/40 px-3 py-2 inline-flex items-center gap-2">
          <Info className="size-4" /> Only a company admin can change these settings.
        </p>
      )}

      {/* PF */}
      <Card>
        {sectionHeader('pf', 'Provident Fund (PF)', 'Employee share deducted on PF wages.')}
        <CardContent className="grid sm:grid-cols-3 gap-4">
          {pctInput('pf', 'employeeRate', 'Employee rate')}
          {pctInput('pf', 'basicPercent', 'Basic as % of gross')}
          {numInput('pf', 'wageCeiling', 'Monthly wage ceiling (₹)')}
        </CardContent>
      </Card>

      {/* ESI */}
      <Card>
        {sectionHeader('esi', 'ESI', 'Applies only when monthly gross is within the ceiling.')}
        <CardContent className="grid sm:grid-cols-2 gap-4">
          {pctInput('esi', 'employeeRate', 'Employee rate')}
          {numInput('esi', 'wageCeiling', 'Monthly gross ceiling (₹)')}
        </CardContent>
      </Card>

      {/* PT */}
      <Card>
        {sectionHeader('pt', 'Professional tax', 'State-specific monthly slabs.')}
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>State preset</Label>
            <Select
              value={cfg.pt.state}
              onValueChange={(code) => {
                const preset = presets?.ptStates?.find((p) => p.code === code);
                setCfg((s) => ({
                  ...s,
                  pt: { ...s.pt, state: code, slabs: preset ? preset.slabs : s.pt.slabs },
                }));
              }}
              disabled={!canEdit}
            >
              <SelectTrigger className="sm:w-96"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(presets?.ptStates || []).map((p) => (
                  <SelectItem key={p.code} value={p.code}>{p.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="text-sm">
            <p className="text-muted-foreground mb-1.5">Current slabs (monthly gross → PT):</p>
            <ul className="space-y-1">
              {cfg.pt.slabs.map((s, i) => (
                <li key={i} className="text-muted-foreground">
                  {s.upTo === null ? 'Above previous slab' : `Up to ₹${Number(s.upTo).toLocaleString('en-IN')}`}
                  {' → '}
                  <span className="text-foreground font-medium">₹{s.amount}</span>
                </li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* TDS */}
      <Card>
        {sectionHeader('tds', 'TDS (income tax)', 'Annualised from monthly gross; slab presets per regime.')}
        <CardContent className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Regime</Label>
              <Select
                value={cfg.tds.regime}
                onValueChange={(regime) => {
                  const preset = presets?.tdsRegimes?.[regime];
                  setCfg((s) => ({
                    ...s,
                    tds: preset
                      ? { ...s.tds, regime, slabs: preset.slabs, standardDeduction: preset.standardDeduction, rebateLimit: preset.rebateLimit, cessRate: preset.cessRate }
                      : { ...s.tds, regime },
                  }));
                }}
                disabled={!canEdit}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NEW">New regime (FY 2025-26)</SelectItem>
                  <SelectItem value="OLD">Old regime</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {numInput('tds', 'standardDeduction', 'Standard deduction (₹/yr)')}
            {numInput('tds', 'rebateLimit', 'Rebate limit (₹ taxable/yr)')}
          </div>
          <div className="text-sm">
            <p className="text-muted-foreground mb-1.5">Slabs (annual taxable income):</p>
            <ul className="space-y-1">
              {cfg.tds.slabs.map((s, i) => (
                <li key={i} className="text-muted-foreground">
                  {s.upTo === null ? 'Above previous slab' : `Up to ₹${Number(s.upTo).toLocaleString('en-IN')}`}
                  {' → '}
                  <span className="text-foreground font-medium">{Math.round(s.rate * 100)}%</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground mt-2">
              Health &amp; education cess: {Math.round(cfg.tds.cessRate * 100)}%. TDS here is an estimate for
              payroll; reconcile with your CA before filing.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
