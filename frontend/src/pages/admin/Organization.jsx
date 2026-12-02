import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Building2, Briefcase, MapPin, Clock3, CalendarDays, Plane,
  Plus, Pencil, Trash2, Users,
} from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Badge } from '../../components/ui/badge';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/tabs';
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from '../../components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../../components/ui/select';
import { QueryError } from '../../components/shared/QueryError';
import { orgApi } from '../../api/org';
import { formatDate } from '../../lib/utils';

const LEAVE_TYPES = [
  { value: 'CASUAL_LEAVE', label: 'Casual leave' },
  { value: 'SICK_LEAVE', label: 'Sick leave' },
  { value: 'EARNED_LEAVE', label: 'Earned leave' },
  { value: 'MATERNITY_LEAVE', label: 'Maternity leave' },
  { value: 'PATERNITY_LEAVE', label: 'Paternity leave' },
  { value: 'COMP_OFF', label: 'Comp-off' },
  { value: 'LOP', label: 'Loss of pay' },
];

/**
 * Entity definitions: fields drive both the table columns and the dialog form.
 * type: text | number | time | date | boolean | select
 */
const ENTITIES = {
  departments: {
    icon: Building2,
    title: 'Departments',
    singular: 'department',
    listKey: 'departments',
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'code', label: 'Code' },
      { key: 'parent', label: 'Parent', render: (row) => row.parent?.name || '—' },
      { key: 'count', label: 'People', render: (row) => row._count?.employees ?? 0 },
    ],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'code', label: 'Code', type: 'text' },
      { key: 'description', label: 'Description', type: 'text' },
    ],
  },
  designations: {
    icon: Briefcase,
    title: 'Designations',
    singular: 'designation',
    listKey: 'designations',
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'code', label: 'Code' },
      { key: 'level', label: 'Level' },
      { key: 'count', label: 'People', render: (row) => row._count?.employees ?? 0 },
    ],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'code', label: 'Code', type: 'text' },
      { key: 'level', label: 'Level (1 = senior-most)', type: 'number' },
      { key: 'description', label: 'Description', type: 'text' },
    ],
  },
  locations: {
    icon: MapPin,
    title: 'Locations',
    singular: 'location',
    listKey: 'locations',
    columns: [
      { key: 'name', label: 'Name', render: (row) => (
        <span className="inline-flex items-center gap-2">
          {row.name}
          {row.isHeadOffice ? <Badge variant="secondary">Head office</Badge> : null}
        </span>
      ) },
      { key: 'city', label: 'City' },
      { key: 'state', label: 'State' },
      { key: 'count', label: 'People', render: (row) => row._count?.employees ?? 0 },
    ],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'code', label: 'Code', type: 'text' },
      { key: 'address', label: 'Address', type: 'text' },
      { key: 'city', label: 'City', type: 'text' },
      { key: 'state', label: 'State', type: 'text' },
      { key: 'isHeadOffice', label: 'Head office', type: 'boolean' },
    ],
  },
  shifts: {
    icon: Clock3,
    title: 'Shifts',
    singular: 'shift',
    listKey: 'shifts',
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'startTime', label: 'Start' },
      { key: 'endTime', label: 'End' },
      { key: 'workingHours', label: 'Hours', render: (row) => `${row.workingHours}h` },
      { key: 'count', label: 'People', render: (row) => row._count?.employees ?? 0 },
    ],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'startTime', label: 'Start time (HH:MM)', type: 'time', required: true },
      { key: 'endTime', label: 'End time (HH:MM)', type: 'time', required: true },
      { key: 'breakDuration', label: 'Break (minutes)', type: 'number' },
      { key: 'gracePeriod', label: 'Late grace period (minutes)', type: 'number' },
    ],
  },
  holidays: {
    icon: CalendarDays,
    title: 'Holidays',
    singular: 'holiday',
    listKey: 'holidays',
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'date', label: 'Date', render: (row) => formatDate(row.date) },
      { key: 'isRecurring', label: 'Repeats yearly', render: (row) => (row.isRecurring ? 'Yes' : 'No') },
    ],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'isRecurring', label: 'Repeats every year', type: 'boolean' },
    ],
  },
  'leave-policies': {
    icon: Plane,
    title: 'Leave policies',
    singular: 'leave policy',
    listKey: 'policies',
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'leaveType', label: 'Type', render: (row) => LEAVE_TYPES.find((t) => t.value === row.leaveType)?.label || row.leaveType },
      { key: 'maxDays', label: 'Days/yr', render: (row) => row.maxDays ?? '—' },
      { key: 'accrualRate', label: 'Accrual/mo', render: (row) => row.accrualRate ?? '—' },
      { key: 'carryForward', label: 'Carry fwd', render: (row) => (row.carryForward ? `Yes (max ${row.maxCarryForward ?? '∞'})` : 'No') },
    ],
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'leaveType', label: 'Leave type', type: 'select', options: LEAVE_TYPES, required: true },
      { key: 'maxDays', label: 'Days per year', type: 'number' },
      { key: 'accrualRate', label: 'Accrual per month (blank = days ÷ 12)', type: 'number', step: '0.05' },
      { key: 'carryForward', label: 'Allow carry-forward', type: 'boolean' },
      { key: 'maxCarryForward', label: 'Max carry-forward days', type: 'number' },
    ],
  },
};

function EntityDialog({ entity, def, editing, open, onClose }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => {
    const base = {};
    def.fields.forEach((f) => {
      const v = editing?.[f.key];
      base[f.key] = f.type === 'boolean' ? !!v : v ?? (f.type === 'date' && f.key === 'date' ? '' : '');
      if (f.type === 'date' && v) base[f.key] = String(v).slice(0, 10);
    });
    return base;
  });

  const mutation = useMutation({
    mutationFn: (payload) =>
      editing
        ? orgApi.update(entity, editing.id, payload)
        : orgApi.create(entity, payload),
    onSuccess: (data) => {
      toast.success(data?.message || 'Saved');
      qc.invalidateQueries({ queryKey: ['org', entity] });
      onClose();
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to save'),
  });

  const submit = (e) => {
    e.preventDefault();
    const payload = {};
    for (const f of def.fields) {
      let v = form[f.key];
      if (f.type === 'number') v = v === '' || v === null ? null : Number(v);
      if (f.type === 'boolean') v = !!v;
      if (v === '' && !f.required) v = null;
      if (f.required && (v === '' || v === null || v === undefined)) {
        toast.error(`${f.label} is required`);
        return;
      }
      payload[f.key] = v;
    }
    mutation.mutate(payload);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${def.singular}` : `New ${def.singular}`}</DialogTitle>
          <DialogDescription>
            {editing ? `Update this ${def.singular}.` : `Add a ${def.singular} to your organization.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {def.fields.map((f) => (
            <div key={f.key} className="space-y-1.5">
              {f.type === 'boolean' ? (
                <div className="flex items-center justify-between">
                  <Label htmlFor={f.key}>{f.label}</Label>
                  <Switch
                    id={f.key}
                    checked={!!form[f.key]}
                    onCheckedChange={(v) => setForm((s) => ({ ...s, [f.key]: v }))}
                  />
                </div>
              ) : f.type === 'select' ? (
                <>
                  <Label>{f.label}</Label>
                  <Select
                    value={form[f.key] || ''}
                    onValueChange={(v) => setForm((s) => ({ ...s, [f.key]: v }))}
                  >
                    <SelectTrigger><SelectValue placeholder={`Select ${f.label.toLowerCase()}`} /></SelectTrigger>
                    <SelectContent>
                      {f.options.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              ) : (
                <>
                  <Label htmlFor={f.key}>{f.label}</Label>
                  <Input
                    id={f.key}
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : 'text'}
                    step={f.step}
                    value={form[f.key] ?? ''}
                    onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                  />
                </>
              )}
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EntitySection({ entity }) {
  const def = ENTITIES[entity];
  const qc = useQueryClient();
  const [dialog, setDialog] = useState(null); // null | { editing }
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['org', entity],
    queryFn: () => orgApi.list(entity),
  });

  const removeMutation = useMutation({
    mutationFn: (id) => orgApi.remove(entity, id),
    onSuccess: () => {
      toast.success(`${def.title.slice(0, -1)} deleted`);
      qc.invalidateQueries({ queryKey: ['org', entity] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to delete'),
  });

  const rows = data?.[def.listKey] || [];

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-lg">{def.title}</CardTitle>
          <CardDescription>{rows.length} active</CardDescription>
        </div>
        <Button size="sm" onClick={() => setDialog({ editing: null })}>
          <Plus className="size-4 mr-1.5" /> Add
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : isError ? (
          <QueryError message={`Couldn't load ${def.title.toLowerCase()}.`} onRetry={refetch} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No {def.title.toLowerCase()} yet — add your first one.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60 text-left text-muted-foreground">
                  {def.columns.map((c) => (
                    <th key={c.key} className="py-2 pr-4 font-medium">{c.label}</th>
                  ))}
                  <th className="py-2 w-20" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-border/40 last:border-0">
                    {def.columns.map((c) => (
                      <td key={c.key} className="py-2.5 pr-4">
                        {c.render ? c.render(row) : row[c.key] ?? '—'}
                      </td>
                    ))}
                    <td className="py-2.5">
                      <div className="flex gap-1 justify-end">
                        <Button
                          variant="ghost" size="icon" className="size-8"
                          onClick={() => setDialog({ editing: row })}
                          aria-label="Edit"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost" size="icon" className="size-8 text-destructive"
                          onClick={() => {
                            toast(`Delete ${def.singular} "${row.name}"?`, {
                              action: { label: 'Delete', onClick: () => removeMutation.mutate(row.id) },
                              cancel: { label: 'Cancel', onClick: () => {} },
                            });
                          }}
                          aria-label="Delete"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      {dialog ? (
        <EntityDialog
          key={dialog.editing?.id || 'new'}
          entity={entity}
          def={def}
          editing={dialog.editing}
          open
          onClose={() => setDialog(null)}
        />
      ) : null}
    </Card>
  );
}

export default function Organization() {
  const [tab, setTab] = useState('departments');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2">
          <Users className="size-6 text-primary" /> Organization
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Departments, designations, locations, shifts, holidays and leave policies.
        </p>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap h-auto">
          {Object.entries(ENTITIES).map(([key, def]) => (
            <TabsTrigger key={key} value={key} className="gap-1.5">
              <def.icon className="size-4" /> {def.title}
            </TabsTrigger>
          ))}
        </TabsList>
        {Object.keys(ENTITIES).map((key) => (
          <TabsContent key={key} value={key} className="mt-4">
            {tab === key ? <EntitySection entity={key} /> : null}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
