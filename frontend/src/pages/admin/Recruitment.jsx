import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Briefcase, Plus, UserPlus, ChevronRight, Calendar, Video,
  IndianRupee, Clock3, CheckCircle2, ArrowRight, History,
} from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { Badge } from '../../components/ui/badge';
import { Skeleton } from '../../components/ui/skeleton';
import { Avatar, AvatarFallback } from '../../components/ui/avatar';
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from '../../components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../../components/ui/select';
import { QueryError } from '../../components/shared/QueryError';
import { recruitmentApi } from '../../api/recruitment';
import { formatDate, getInitials } from '../../lib/utils';

const STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'];
const STAGE_META = {
  APPLIED: { label: 'Applied', color: 'bg-sky-500' },
  SCREENING: { label: 'Screening', color: 'bg-amber-500' },
  INTERVIEW: { label: 'Interview', color: 'bg-violet-500' },
  OFFER: { label: 'Offer', color: 'bg-emerald-500' },
  HIRED: { label: 'Hired', color: 'bg-green-600' },
  REJECTED: { label: 'Rejected', color: 'bg-rose-500' },
};
const JOB_TYPES = [
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'PART_TIME', label: 'Part-time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'INTERN', label: 'Intern' },
];

function RequisitionDialog({ open, onClose }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ title: '', jobType: 'FULL_TIME', openings: 1, department: '', location: '', description: '' });
  const mutation = useMutation({
    mutationFn: () => recruitmentApi.createRequisition({
      ...form,
      openings: Number(form.openings) || 1,
      department: form.department || null,
      location: form.location || null,
      description: form.description || null,
    }),
    onSuccess: () => {
      toast.success('Job requisition created');
      qc.invalidateQueries({ queryKey: ['recruitment'] });
      onClose();
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to create requisition'),
  });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New job requisition</DialogTitle>
          <DialogDescription>An open role candidates can be pipelined against.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); if (!form.title.trim()) return toast.error('Title is required'); mutation.mutate(); }} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Title *</Label>
            <Input value={form.title} onChange={(e) => setForm((s) => ({ ...s, title: e.target.value }))} placeholder="e.g. Backend Engineer" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={form.jobType} onValueChange={(v) => setForm((s) => ({ ...s, jobType: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{JOB_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Openings</Label>
              <Input type="number" min="1" value={form.openings} onChange={(e) => setForm((s) => ({ ...s, openings: e.target.value }))} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Input value={form.department} onChange={(e) => setForm((s) => ({ ...s, department: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Location</Label>
              <Input value={form.location} onChange={(e) => setForm((s) => ({ ...s, location: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Textarea rows={3} value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Creating…' : 'Create'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CandidateDialog({ open, onClose, requisitions }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '', phone: '', jobRequisitionId: '',
    expectedSalary: '', experience: '', source: '', resumeUrl: '',
  });
  const mutation = useMutation({
    mutationFn: () => recruitmentApi.createCandidate({
      firstName: form.firstName, lastName: form.lastName, email: form.email,
      phone: form.phone || null,
      jobRequisitionId: form.jobRequisitionId || null,
      expectedSalary: form.expectedSalary ? Number(form.expectedSalary) : null,
      experience: form.experience ? Number(form.experience) : null,
      source: form.source || null,
      resumeUrl: form.resumeUrl || '',
    }),
    onSuccess: () => {
      toast.success('Candidate added to the pipeline');
      qc.invalidateQueries({ queryKey: ['recruitment'] });
      onClose();
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to add candidate'),
  });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add candidate</DialogTitle>
          <DialogDescription>They start in the Applied stage.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim()) {
              return toast.error('Name and email are required');
            }
            mutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>First name *</Label><Input value={form.firstName} onChange={(e) => setForm((s) => ({ ...s, firstName: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label>Last name *</Label><Input value={form.lastName} onChange={(e) => setForm((s) => ({ ...s, lastName: e.target.value }))} /></div>
          </div>
          <div className="space-y-1.5"><Label>Email *</Label><Input type="email" value={form.email} onChange={(e) => setForm((s) => ({ ...s, email: e.target.value }))} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm((s) => ({ ...s, phone: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label>Experience (years)</Label><Input type="number" step="0.5" value={form.experience} onChange={(e) => setForm((s) => ({ ...s, experience: e.target.value }))} /></div>
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={form.jobRequisitionId || 'none'} onValueChange={(v) => setForm((s) => ({ ...s, jobRequisitionId: v === 'none' ? '' : v }))}>
              <SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Unassigned</SelectItem>
                {requisitions.map((r) => <SelectItem key={r.id} value={r.id}>{r.title}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Expected CTC (₹/yr)</Label><Input type="number" value={form.expectedSalary} onChange={(e) => setForm((s) => ({ ...s, expectedSalary: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label>Source</Label><Input placeholder="LinkedIn, referral…" value={form.source} onChange={(e) => setForm((s) => ({ ...s, source: e.target.value }))} /></div>
          </div>
          <div className="space-y-1.5"><Label>Resume URL</Label><Input type="url" placeholder="https://…" value={form.resumeUrl} onChange={(e) => setForm((s) => ({ ...s, resumeUrl: e.target.value }))} /></div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Adding…' : 'Add candidate'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CandidateDetail({ candidate, onClose }) {
  const qc = useQueryClient();
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertForm, setConvertForm] = useState({ joiningDate: '', salary: '' });
  const [interviewForm, setInterviewForm] = useState({ scheduledAt: '', meetingLink: '' });
  const [showInterview, setShowInterview] = useState(false);

  const detail = useQuery({
    queryKey: ['recruitment', 'candidate', candidate.id],
    queryFn: () => recruitmentApi.candidate(candidate.id),
  });
  const c = detail.data?.candidate || candidate;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['recruitment'] });
  };

  const moveMutation = useMutation({
    mutationFn: (stage) => recruitmentApi.moveStage(candidate.id, stage),
    onSuccess: (d) => { toast.success(d?.message || 'Stage updated'); invalidate(); },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to move candidate'),
  });
  const interviewMutation = useMutation({
    mutationFn: () => recruitmentApi.scheduleInterview(candidate.id, {
      type: 'VIDEO',
      scheduledAt: new Date(interviewForm.scheduledAt).toISOString(),
      duration: 60,
      interviewerIds: [],
      meetingLink: interviewForm.meetingLink || '',
    }),
    onSuccess: () => { toast.success('Interview scheduled'); setShowInterview(false); invalidate(); },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to schedule interview'),
  });
  const convertMutation = useMutation({
    mutationFn: () => recruitmentApi.convert(candidate.id, {
      joiningDate: convertForm.joiningDate,
      salary: convertForm.salary ? Number(convertForm.salary) : undefined,
    }),
    onSuccess: (d) => { toast.success(d?.message || 'Candidate hired'); setConvertOpen(false); invalidate(); onClose(); },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to hire candidate'),
  });

  const isClosed = c.currentStage === 'HIRED';

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <Avatar className="size-9"><AvatarFallback>{getInitials(`${c.firstName} ${c.lastName}`)}</AvatarFallback></Avatar>
            {c.firstName} {c.lastName}
            <Badge className={`${STAGE_META[c.currentStage]?.color || 'bg-muted'} text-white`}>{STAGE_META[c.currentStage]?.label || c.currentStage}</Badge>
          </DialogTitle>
          <DialogDescription>
            {c.jobRequisition?.title || 'No role assigned'} · {c.email}{c.phone ? ` · ${c.phone}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-border/60 p-3">
              <p className="text-muted-foreground text-xs">Experience</p>
              <p className="font-medium">{c.experience != null ? `${c.experience} yrs` : '—'}</p>
            </div>
            <div className="rounded-lg border border-border/60 p-3">
              <p className="text-muted-foreground text-xs">Expected CTC</p>
              <p className="font-medium">{c.expectedSalary ? `₹${Number(c.expectedSalary).toLocaleString('en-IN')}` : '—'}</p>
            </div>
          </div>

          {c.resumeUrl ? (
            <a href={c.resumeUrl} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
              View resume
            </a>
          ) : null}

          {!isClosed && (
            <div className="flex flex-wrap items-center gap-2">
              <Select onValueChange={(v) => moveMutation.mutate(v)}>
                <SelectTrigger className="w-44"><SelectValue placeholder="Move to stage…" /></SelectTrigger>
                <SelectContent>
                  {STAGES.filter((st) => st !== 'HIRED' && st !== c.currentStage).map((st) => (
                    <SelectItem key={st} value={st}>{STAGE_META[st].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={() => setShowInterview((v) => !v)}>
                <Calendar className="size-4 mr-1.5" /> Schedule interview
              </Button>
              <Button size="sm" onClick={() => setConvertOpen(true)} className="gap-1.5">
                <CheckCircle2 className="size-4" /> Hire
              </Button>
            </div>
          )}

          {showInterview && (
            <div className="rounded-lg border border-border/60 p-3 space-y-3">
              <div className="space-y-1.5">
                <Label>When</Label>
                <Input type="datetime-local" value={interviewForm.scheduledAt} onChange={(e) => setInterviewForm((s) => ({ ...s, scheduledAt: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Meeting link</Label>
                <Input type="url" placeholder="https://meet…" value={interviewForm.meetingLink} onChange={(e) => setInterviewForm((s) => ({ ...s, meetingLink: e.target.value }))} />
              </div>
              <Button size="sm" disabled={!interviewForm.scheduledAt || interviewMutation.isPending} onClick={() => interviewMutation.mutate()}>
                {interviewMutation.isPending ? 'Scheduling…' : 'Schedule'}
              </Button>
            </div>
          )}

          {convertOpen && (
            <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-3">
              <p className="font-medium flex items-center gap-1.5"><UserPlus className="size-4" /> Convert to employee</p>
              <p className="text-xs text-muted-foreground">
                Creates their employee account and emails them a temporary password.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Joining date *</Label>
                  <Input type="date" value={convertForm.joiningDate} onChange={(e) => setConvertForm((s) => ({ ...s, joiningDate: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Monthly salary (₹)</Label>
                  <Input type="number" value={convertForm.salary} onChange={(e) => setConvertForm((s) => ({ ...s, salary: e.target.value }))} />
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" disabled={!convertForm.joiningDate || convertMutation.isPending} onClick={() => convertMutation.mutate()}>
                  {convertMutation.isPending ? 'Hiring…' : 'Confirm hire'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConvertOpen(false)}>Cancel</Button>
              </div>
            </div>
          )}

          {(c.interviews?.length || 0) > 0 && (
            <div>
              <p className="font-medium mb-2 flex items-center gap-1.5"><Video className="size-4" /> Interviews</p>
              <ul className="space-y-1.5">
                {c.interviews.map((iv) => (
                  <li key={iv.id} className="flex items-center gap-2 text-muted-foreground">
                    <Clock3 className="size-3.5" />
                    {formatDate(iv.scheduledAt)} · {iv.type} · {iv.status}
                    {iv.rating ? <Badge variant="secondary">{iv.rating}/5</Badge> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(c.stageHistory?.length || 0) > 0 && (
            <div>
              <p className="font-medium mb-2 flex items-center gap-1.5"><History className="size-4" /> History</p>
              <ul className="space-y-1.5">
                {c.stageHistory.map((h) => (
                  <li key={h.id} className="flex items-center gap-2 text-muted-foreground">
                    <ArrowRight className="size-3.5" />
                    {h.fromStage ? `${STAGE_META[h.fromStage]?.label || h.fromStage} → ` : ''}
                    {STAGE_META[h.toStage]?.label || h.toStage}
                    <span className="text-xs">· {formatDate(h.createdAt)}</span>
                    {h.notes ? <span className="text-xs italic">“{h.notes}”</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Recruitment() {
  const [dialog, setDialog] = useState(null); // 'requisition' | 'candidate' | { candidate }
  const requisitions = useQuery({
    queryKey: ['recruitment', 'requisitions'],
    queryFn: () => recruitmentApi.requisitions(),
  });
  const candidates = useQuery({
    queryKey: ['recruitment', 'candidates'],
    queryFn: () => recruitmentApi.candidates({ limit: 200 }),
  });

  const byStage = useMemo(() => {
    const groups = Object.fromEntries(STAGES.map((s) => [s, []]));
    (candidates.data?.candidates || []).forEach((c) => {
      (groups[c.currentStage] || groups.APPLIED).push(c);
    });
    return groups;
  }, [candidates.data]);

  const reqs = requisitions.data?.requisitions || [];
  const openReqs = reqs.filter((r) => r.status === 'OPEN');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2">
            <Briefcase className="size-6 text-primary" /> Recruitment
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track candidates from application to hire.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setDialog('requisition')}>
            <Plus className="size-4 mr-1.5" /> Job requisition
          </Button>
          <Button onClick={() => setDialog('candidate')}>
            <UserPlus className="size-4 mr-1.5" /> Add candidate
          </Button>
        </div>
      </div>

      {/* Open roles strip */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Open roles</CardTitle>
          <CardDescription>
            {openReqs.length} open · {reqs.filter((r) => r.status === 'FILLED').length} filled
          </CardDescription>
        </CardHeader>
        <CardContent>
          {requisitions.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : requisitions.isError ? (
            <QueryError message="Couldn't load job requisitions." onRetry={requisitions.refetch} />
          ) : reqs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No roles yet — create a job requisition to start hiring.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {reqs.map((r) => (
                <Badge key={r.id} variant={r.status === 'OPEN' ? 'secondary' : 'outline'} className="py-1.5 px-3 gap-1.5">
                  {r.title}
                  <span className="text-muted-foreground">{r.filled}/{r.openings}</span>
                  {r.status !== 'OPEN' ? <span className="text-[10px] uppercase">{r.status}</span> : null}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pipeline board */}
      {candidates.isError ? (
        <QueryError message="Couldn't load the candidate pipeline." onRetry={candidates.refetch} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {STAGES.map((stage) => (
            <div key={stage} className="rounded-xl border border-border/60 bg-card/60">
              <div className="px-3 py-2.5 border-b border-border/60 flex items-center gap-2">
                <span className={`size-2 rounded-full ${STAGE_META[stage].color}`} />
                <span className="text-sm font-semibold">{STAGE_META[stage].label}</span>
                <span className="ml-auto text-xs text-muted-foreground">{byStage[stage].length}</span>
              </div>
              <div className="p-2 space-y-2 min-h-24 max-h-[28rem] overflow-y-auto">
                {candidates.isLoading ? (
                  <Skeleton className="h-16 w-full" />
                ) : byStage[stage].length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">—</p>
                ) : (
                  byStage[stage].map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setDialog({ candidate: c })}
                      className="w-full text-left rounded-lg border border-border/50 bg-background p-2.5 hover:border-primary/50 transition-colors"
                    >
                      <p className="text-sm font-medium truncate">{c.firstName} {c.lastName}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {c.jobRequisition?.title || 'Unassigned'}
                      </p>
                      {c.expectedSalary ? (
                        <p className="text-xs text-muted-foreground mt-1 inline-flex items-center gap-0.5">
                          <IndianRupee className="size-3" />
                          {Number(c.expectedSalary).toLocaleString('en-IN')}
                        </p>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {dialog === 'requisition' && <RequisitionDialog open onClose={() => setDialog(null)} />}
      {dialog === 'candidate' && <CandidateDialog open onClose={() => setDialog(null)} requisitions={openReqs} />}
      {dialog?.candidate && <CandidateDetail candidate={dialog.candidate} onClose={() => setDialog(null)} />}
    </div>
  );
}
