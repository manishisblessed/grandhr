import React, { useMemo, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Users,
  CalendarCheck2,
  Plane,
  Wallet,
  FileText,
  Bot,
  Bell,
  LifeBuoy,
  Sparkles,
  Settings,
  ShieldCheck,
  Mail,
  BarChart3,
  Smartphone,
  Briefcase,
  Network,
  Building2,
  Landmark,
} from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { PageTransition } from './PageTransition';
import { SubscriptionBanner } from './SubscriptionBanner';
import { useAuth } from '../../contexts/AuthContext';

const baseNavItems = [
  {
    label: 'Overview',
    items: [
      { to: '/hr/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
    ],
  },
  {
    label: 'People',
    items: [
      { to: '/hr/employees', label: 'Employees', icon: Users },
      { to: '/hr/recruitment', label: 'Recruitment', icon: Briefcase, badge: 'NEW' },
      { to: '/hr/org-chart', label: 'Org chart', icon: Network, badge: 'NEW' },
      { to: '/hr/organization', label: 'Organization', icon: Building2, badge: 'NEW' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { to: '/hr/attendance', label: 'Attendance', icon: CalendarCheck2 },
      { to: '/hr/leaves', label: 'Leaves', icon: Plane },
      { to: '/hr/payroll', label: 'Payroll', icon: Wallet },
      { to: '/hr/statutory', label: 'Statutory (India)', icon: Landmark, badge: 'NEW' },
      { to: '/hr/reports', label: 'Reports', icon: BarChart3, badge: 'NEW' },
    ],
  },
  {
    label: 'Documents',
    items: [
      { to: '/hr/templates', label: 'Template Studio', icon: Sparkles, badge: 'NEW' },
      { to: '/hr/email-studio', label: 'Email Studio', icon: Mail, badge: 'NEW' },
      { to: '/hr/salary-slip', label: 'Salary Slip', icon: FileText },
      { to: '/hr/offer-letter', label: 'Offer Letter', icon: FileText },
      { to: '/hr/appointment-letter', label: 'Appointment Letter', icon: FileText },
      { to: '/hr/increment-letter', label: 'Increment Letter', icon: FileText },
      { to: '/hr/relieving-letter', label: 'Relieving Letter', icon: FileText },
      { to: '/hr/termination-letter', label: 'Termination Letter', icon: FileText },
      { to: '/hr/warning-letter', label: 'Warning Letter', icon: FileText },
      { to: '/hr/experience-letter', label: 'Experience Letter', icon: FileText },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { to: '/hr/automation', label: 'Automation', icon: Bot },
      { to: '/hr/notifications', label: 'Notifications', icon: Bell },
      { to: '/hr/security', label: 'Security', icon: ShieldCheck },
      { to: '/hr/mobile-app', label: 'Mobile app', icon: Smartphone, badge: 'NEW' },
      { to: '/hr/support', label: 'Support', icon: LifeBuoy },
      { to: '/super-admin', label: 'Super Admin', icon: ShieldCheck, superAdminOnly: true },
    ],
  },
];

export function AdminShell({ title }) {
  const location = useLocation();
  const { role } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const sidebarItems = useMemo(
    () =>
      baseNavItems.map((group) => ({
        ...group,
        items: group.items.filter((item) => !item.superAdminOnly || role === 'SUPER_ADMIN'),
      })),
    [role]
  );
  return (
    <div className="min-h-screen bg-background text-foreground flex">
      <Sidebar
        items={sidebarItems}
        header="GrandHR"
        mobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar title={title} onMenuClick={() => setMobileNavOpen(true)} />
        <SubscriptionBanner />
        <main className="flex-1 overflow-x-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <PageTransition key={location.pathname} className="px-4 md:px-8 py-6">
              <Outlet />
            </PageTransition>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
