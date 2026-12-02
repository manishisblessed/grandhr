import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  BadgeCheck, TrendingUp, ArrowLeftRight, LogOut, History, AlertTriangle,
} from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Badge } from '../../components/ui/badge';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '../../components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../../components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/tabs';
import { lifecycleApi } from '../../api/recruitment';
import { orgApi } from '../../api/org';
import { formatDate } from '../../lib/utils';

const EVENT_LABELS = {
  JOINING: 'Joined',
  PROBATION_START: 'Probation started',
  PROBATION_END: 'Probation ended',
  CONFIRMATION: 'Confirmed',
  TRANSFER: 'Transferred',
  PROMOTION: 'Promoted',
  SALARY_REVISION: 'Salary revised',
  EXIT: 'Exited',
  RESIGNATION: 'Resigned',
  TERMINATION: 'Terminated',
};

const STATUS_VARIANT = {
  PROBATION: 'warning',
  CONFIRMED: 'success',
  RESIGNED: 'outline',
  TERMINATED: 'destructive',
  NOTICE_PERIOD: 'warning',
};

/**
 * Lifecycle actions for one employee (P4): confirm probation, promote,
 * transfer, and offboard (resignation/termination). Offboarding deactivates
 * the person's login immediately.
 */
export function LifecycleDialog({ employee, onClose }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState('actions');

  const history = useQuery({
    queryKey: ['lifecycle', employee.id],
    queryFn: () => lifecycleApi.history(employee.id),
  });
  const designations = useQuery({
    queryKey: ['org', 'designations'],
    queryFn: () => orgApi.list('designations'),
  });
  const departments = useQuery({
    queryKey: ['org', 'departments'],
    queryFn: () => orgApi.list('departments'),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['hr-employees'] });
    qc.invalidateQueries({ queryKey: ['lifecycle', employee.id] });
  };
  const onError = (e) => toast.error(e?.response?.data?.message || 'Action failed');

  const confirmMut = useMutation({
    mutationFn: () => lifecycleApi.confirm(employee.id),
    onSuccess: (d) => { toast.success(d?.message || 'Confirmed'); invalidate(); },
    onError,
  });

  const [promo, setPromo] = useState({ designationId: '', salary: '', reason: '' });
  const promoteMut = useMutation({
    mutationFn: () => lifecycleApi.promote(employee.id, {
      designationId: promo.designationId,
      salary: promo.salary ? Number(promo.salary) : undefined,
      reason: promo.reason || undefined,
    }),
    onSuccess: (d) => { toast.success(d?.message || 'Promoted'); setPromo({ designationId: '', salary: '', reason: '' }); invalidate(); },
    onError,
  });

  const [move, setMove] = useState({ departmentId: '', reason: '' });
  const transferMut = useMutation({
    mutationFn: () => lifecycleApi.transfer(employee.id, {
      departmentId: move.departmentId || undefined,
      reason: move.reason || undefined,
    }),
    onSuccess: (d) => { toast.success(d?.message || 'Transferred'); setMove({ departmentId: '', reason: '' }); invalidate(); },
    onError,
  });

  const [exit, setExit] = useState({ type: 'resign', lastWorkingDate: '', reason: '' });
  const exitMut = useMutation({
    mutationFn: () => (exit.type === 'resign'
      ? lifecycleApi.resign(employee.id, { lastWorkingDate: exit.lastWorkingDate, reason: exit.reason || undefined })
      : lifecycleApi.terminate(employee.id, { lastWorkingDate: exit.lastWorkingDate, reason: exit.reason || undefined })),
    onSuccess: (d) => { toast.success(d?.message || 'Offboarded'); invalidate(); onClose(); },
    onError,
  });

  const status = employee.employmentStatus || 'PROBATION';
  const events = history.data?.events || [];

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {employee.firstName} {employee.lastName}
            <Badge variant={STATUS_VARIANT[status] || 'outline'}>{status}</Badge>
          </DialogTitle>
          <DialogDescription>Lifecycle actions and history.</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="w-full">
            <TabsTrigger value="actions" className="flex-1">Actions</TabsTrigger>
            <TabsTrigger value="history" className="flex-1 gap-1.5">
              <History className="size-4" /> History {events.length ? `(${events.length})` : ''}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="actions" className="mt-4 space-y-4">
            {status === 'PROBATION' && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2">
                <p className="font-medium flex items-center gap-1.5 text-sm">
                  <BadgeCheck className="size-4 text-emerald-600" /> Confirm employment
                </p>
                <p className="text-xs text-muted-foreground">End probation and mark this employee as confirmed.</p>
                <Button size="sm" onClick={() => confirmMut.mutate()} disabled={confirmMut.isPending}>
                  {confirmMut.isPending ? 'Confirming…' : 'Confirm now'}
                </Button>
              </div>
            )}

            {/* Promote */}
            <div className="rounded-lg border border-border/60 p-4 space-y-3">
              <p className="font-medium flex items-center gap-1.5 text-sm">
                <TrendingUp className="size-4 text-primary" /> Promote
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">New designation *</Label>
                  <Select value={promo.designationId} onValueChange={(v) => setPromo((s) => ({ ...s, designationId: v }))}>
                    <SelectTrigger><SelectValue placeholder="Pick designation" /></SelectTrigger>
                    <SelectContent>
                      {(designations.data?.designations || []).map((d) => (
                        <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!designations.isLoading && !(designations.data?.designations || []).length ? (
                    <p className="text-[11px] text-muted-foreground">No designations yet — add them under Organization.</p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">New monthly salary (₹)</Label>
                  <Input type="number" value={promo.salary} onChange={(e) => setPromo((s) => ({ ...s, salary: e.target.value }))} />
                </div>
              </div>
              <Input placeholder="Reason (optional)" value={promo.reason} onChange={(e) => setPromo((s) => ({ ...s, reason: e.target.value }))} />
              <Button size="sm" variant="outline" disabled={!promo.designationId || promoteMut.isPending} onClick={() => promoteMut.mutate()}>
                {promoteMut.isPending ? 'Promoting…' : 'Promote'}
              </Button>
            </div>

            {/* Transfer */}
            <div className="rounded-lg border border-border/60 p-4 space-y-3">
              <p className="font-medium flex items-center gap-1.5 text-sm">
                <ArrowLeftRight className="size-4 text-primary" /> Transfer department
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Select value={move.departmentId} onValueChange={(v) => setMove((s) => ({ ...s, departmentId: v }))}>
                  <SelectTrigger><SelectValue placeholder="New department" /></SelectTrigger>
                  <SelectContent>
                    {(departments.data?.departments || []).map((d) => (
                      <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input placeholder="Reason (optional)" value={move.reason} onChange={(e) => setMove((s) => ({ ...s, reason: e.target.value }))} />
              </div>
              <Button size="sm" variant="outline" disabled={!move.departmentId || transferMut.isPending} onClick={() => transferMut.mutate()}>
                {transferMut.isPending ? 'Transferring…' : 'Transfer'}
              </Button>
            </div>

            {/* Offboard */}
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 space-y-3">
              <p className="font-medium flex items-center gap-1.5 text-sm text-destructive">
                <LogOut className="size-4" /> Offboard
              </p>
              <p className="text-xs text-muted-foreground flex items-start gap-1.5">
                <AlertTriangle className="size-3.5 mt-0.5 shrink-0" />
                This deactivates their login immediately and records the exit. Their records (payslips,
                documents) are retained for compliance.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Type</Label>
                  <Select value={exit.type} onValueChange={(v) => setExit((s) => ({ ...s, type: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="resign">Resignation</SelectItem>
                      <SelectItem value="terminate">Termination</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Last working date *</Label>
                  <Input type="date" value={exit.lastWorkingDate} onChange={(e) => setExit((s) => ({ ...s, lastWorkingDate: e.target.value }))} />
                </div>
              </div>
              <Input placeholder="Reason" value={exit.reason} onChange={(e) => setExit((s) => ({ ...s, reason: e.target.value }))} />
              <Button
                size="sm"
                variant="destructive"
                disabled={!exit.lastWorkingDate || exitMut.isPending}
                onClick={() =>
                  toast(`Offboard ${employee.firstName}? Their login stops working immediately.`, {
                    action: { label: 'Offboard', onClick: () => exitMut.mutate() },
                    cancel: { label: 'Cancel', onClick: () => {} },
                  })
                }
              >
                {exitMut.isPending ? 'Processing…' : exit.type === 'resign' ? 'Process resignation' : 'Terminate'}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="history" className="mt-4">
            {history.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : events.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No lifecycle events yet.</p>
            ) : (
              <ol className="space-y-3">
                {events.map((ev) => (
                  <li key={ev.id} className="flex gap-3 text-sm">
                    <div className="size-2 rounded-full bg-primary mt-1.5 shrink-0" />
                    <div>
                      <p className="font-medium">{EVENT_LABELS[ev.eventType] || ev.eventType}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(ev.eventDate)}
                        {ev.reason ? ` · ${ev.reason}` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
