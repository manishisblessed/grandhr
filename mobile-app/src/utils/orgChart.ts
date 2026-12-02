import { OrgChartPerson } from '../types';

export interface OrgChart {
  byId: Map<string, OrgChartPerson>;
  reports: Map<string, OrgChartPerson[]>;
  roots: OrgChartPerson[];
  /** Everyone below a person, not just direct reports. */
  teamSize: Map<string, number>;
}

export function buildOrgChart(people: OrgChartPerson[]): OrgChart {
  const byId = new Map(people.map((p) => [p.id, p]));
  const reports = new Map<string, OrgChartPerson[]>();
  const roots: OrgChartPerson[] = [];
  for (const p of people) {
    // A manager who is inactive (absent from the list) makes this person a root.
    if (p.managerId && p.managerId !== p.id && byId.has(p.managerId)) {
      const list = reports.get(p.managerId) || [];
      list.push(p);
      reports.set(p.managerId, list);
    } else {
      roots.push(p);
    }
  }

  const teamSize = new Map<string, number>();
  const sizeOf = (id: string, seen: Set<string>): number => {
    const cached = teamSize.get(id);
    if (cached !== undefined) return cached;
    if (seen.has(id)) return 0; // manager cycle in bad data
    seen.add(id);
    let total = 0;
    for (const r of reports.get(id) || []) total += 1 + sizeOf(r.id, seen);
    teamSize.set(id, total);
    return total;
  };
  for (const p of people) sizeOf(p.id, new Set());

  const bySize = (a: OrgChartPerson, b: OrgChartPerson) =>
    (teamSize.get(b.id) || 0) - (teamSize.get(a.id) || 0) || a.name.localeCompare(b.name);
  reports.forEach((list) => list.sort(bySize));
  roots.sort(bySize);
  return { byId, reports, roots, teamSize };
}

/** Managers above a person, top first. Stops at a missing manager or a cycle. */
export function managersAbove(chart: OrgChart, id: string): OrgChartPerson[] {
  const chain: OrgChartPerson[] = [];
  const seen = new Set([id]);
  let cur = chart.byId.get(id)?.managerId;
  while (cur && chart.byId.has(cur) && !seen.has(cur)) {
    seen.add(cur);
    const manager = chart.byId.get(cur)!;
    chain.unshift(manager);
    cur = manager.managerId;
  }
  return chain;
}
