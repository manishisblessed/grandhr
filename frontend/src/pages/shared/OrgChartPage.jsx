import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Network, ChevronDown, ChevronRight, Search } from 'lucide-react';

import { Card, CardContent } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { Skeleton } from '../../components/ui/skeleton';
import { Avatar, AvatarFallback } from '../../components/ui/avatar';
import { QueryError } from '../../components/shared/QueryError';
import { orgApi } from '../../api/org';
import { getInitials } from '../../lib/utils';

/**
 * Server-backed org chart (P4): builds a reporting tree from employees'
 * managerId links. People without a manager are roots; everyone in the
 * company can view it (names, titles and departments only).
 */

function buildTree(employees) {
  const byId = new Map(employees.map((e) => [e.id, { ...e, children: [] }]));
  const roots = [];
  for (const node of byId.values()) {
    const parent = node.managerId ? byId.get(node.managerId) : null;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const sortRec = (nodes) => {
    nodes.sort((a, b) => b.children.length - a.children.length || a.name.localeCompare(b.name));
    nodes.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}

function matches(node, q) {
  return (
    node.name.toLowerCase().includes(q) ||
    (node.designation || '').toLowerCase().includes(q) ||
    (node.department || '').toLowerCase().includes(q)
  );
}

/** Keep nodes that match or have a matching descendant. */
function filterTree(nodes, q) {
  if (!q) return nodes;
  const out = [];
  for (const n of nodes) {
    const kids = filterTree(n.children, q);
    if (matches(n, q) || kids.length) out.push({ ...n, children: kids });
  }
  return out;
}

function PersonNode({ node, depth = 0 }) {
  const [open, setOpen] = useState(depth < 2);
  const hasKids = node.children.length > 0;
  return (
    <div className={depth > 0 ? 'ml-5 border-l border-border/60 pl-4' : ''}>
      <div className="flex items-center gap-2.5 py-1.5">
        {hasKids ? (
          <button
            onClick={() => setOpen((v) => !v)}
            className="size-5 grid place-items-center rounded text-muted-foreground hover:bg-muted"
            aria-label={open ? 'Collapse' : 'Expand'}
          >
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
        ) : (
          <span className="size-5" />
        )}
        <Avatar className="size-8">
          <AvatarFallback className="text-xs">{getInitials(node.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="text-sm font-medium leading-tight truncate">{node.name}</p>
          <p className="text-xs text-muted-foreground truncate">
            {[node.designation, node.department].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        {hasKids ? (
          <Badge variant="outline" className="ml-1 shrink-0 text-[10px]">
            {node.children.length}
          </Badge>
        ) : null}
      </div>
      {open && hasKids ? (
        <div>
          {node.children.map((child) => (
            <PersonNode key={child.id} node={child} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function OrgChartPage() {
  const [search, setSearch] = useState('');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['org', 'chart'],
    queryFn: () => orgApi.chart(),
  });

  const tree = useMemo(() => buildTree(data?.employees || []), [data]);
  const visible = useMemo(() => filterTree(tree, search.trim().toLowerCase()), [tree, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2">
            <Network className="size-6 text-primary" /> Org chart
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Who reports to whom — {data?.employees?.length ?? '…'} people.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people, titles, teams…"
            className="pl-9"
          />
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          {isLoading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : isError ? (
            <QueryError message="Couldn't load the org chart." onRetry={refetch} />
          ) : visible.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">
              {search ? 'No one matches that search.' : 'No employees yet.'}
            </p>
          ) : (
            <div className="space-y-2">
              {visible.map((root) => (
                <PersonNode key={root.id} node={root} />
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground mt-6">
            Reporting lines come from each employee's manager field. Update them in
            Employees → edit, or via a transfer in the employee's lifecycle actions.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
