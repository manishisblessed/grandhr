import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ShieldCheck, Lock, Database, Server, FileCheck2, UserCheck,
  AlertCircle, Mail, Globe, KeyRound,
} from 'lucide-react';

/**
 * Trust & security page (P4). Every claim here is honest and verifiable in the
 * codebase or infrastructure — no certifications we don't hold, no invented
 * uptime numbers.
 */

const PRACTICES = [
  {
    icon: UserCheck,
    title: 'Tenant isolation, tested',
    body: 'Every company\'s data is scoped to that company at the API layer, with a second, independent guard at the database query layer. Our automated test suite attacks these boundaries (cross-tenant reads, forged tokens, role escalation) on every change.',
  },
  {
    icon: Lock,
    title: 'Encryption',
    body: 'All traffic is encrypted in transit with TLS. Sensitive identity fields (PAN, Aadhaar, bank details) are additionally encrypted at rest with AES-256-GCM, separate from the database password.',
  },
  {
    icon: KeyRound,
    title: 'Access control',
    body: 'Role-based access (admin, HR, manager, employee) enforced on the server, never only in the UI. Sessions use HttpOnly cookies with CSRF protection on the web and short-lived rotating tokens on mobile. Multi-factor authentication is available for all accounts.',
  },
  {
    icon: Database,
    title: 'Backups',
    body: 'The database is backed up daily with point-in-time recovery supported by our managed Postgres provider. Restores are drilled, not assumed.',
  },
  {
    icon: Server,
    title: 'Infrastructure',
    body: 'Hosted on AWS (Mumbai region) behind nginx with security headers, rate limiting on every endpoint, and structured audit logs with request IDs.',
  },
  {
    icon: FileCheck2,
    title: 'Payments',
    body: 'Billing runs through Razorpay. Card and bank details never touch our servers; we verify every payment signature cryptographically before activating a subscription.',
  },
];

export default function Trust() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-4xl px-6 py-16">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="size-12 rounded-xl bg-primary/10 border border-primary/20 grid place-items-center text-primary">
              <ShieldCheck className="size-6" />
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
              Trust &amp; security
            </h1>
          </div>
          <p className="text-muted-foreground text-lg max-w-2xl">
            GrandHR holds your employees' most personal data — salaries, identity documents,
            bank details. Here is exactly how we protect it. No vanity badges, no claims we
            can't back.
          </p>
        </motion.div>

        <div className="grid sm:grid-cols-2 gap-4 mt-10">
          {PRACTICES.map((p, i) => (
            <motion.div
              key={p.title}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.4 }}
              className="rounded-xl border border-border/60 bg-card p-5"
            >
              <div className="flex items-center gap-2.5 mb-2">
                <p.icon className="size-5 text-primary" />
                <h2 className="font-semibold">{p.title}</h2>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">{p.body}</p>
            </motion.div>
          ))}
        </div>

        <div className="mt-12 rounded-xl border border-border/60 bg-card p-6">
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <Globe className="size-5 text-primary" /> DPDP Act (India) readiness
          </h2>
          <div className="mt-3 space-y-3 text-sm text-muted-foreground leading-relaxed">
            <p>
              Under the Digital Personal Data Protection Act, 2023, your company is the Data
              Fiduciary for employee data and GrandHR acts as a Data Processor on your
              instructions. We support your obligations with:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Data stored in India (AWS Mumbai) by default.</li>
              <li>Employee self-service access to their own data, and account deletion on request
                (see <Link className="text-primary underline underline-offset-2" to="/account-deletion">account deletion</Link>).</li>
              <li>Purpose limitation: we use employee data only to provide the HR service — never
                for advertising, and we do not sell it.</li>
              <li>Data export on request, so you can meet data-principal requests for access and portability.</li>
              <li>Breach notification to affected customers without undue delay.</li>
            </ul>
            <p>
              We are an early-stage product and do not yet hold third-party certifications such
              as SOC 2 or ISO 27001. We'd rather tell you that plainly than imply otherwise;
              certification is on our roadmap as we grow.
            </p>
          </div>
        </div>

        <div className="mt-8 rounded-xl border border-border/60 bg-card p-6">
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <AlertCircle className="size-5 text-primary" /> Report a security issue
          </h2>
          <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
            Found a vulnerability? We take reports seriously and respond quickly. Email{' '}
            <a href="mailto:support@grandhr.in" className="text-primary underline underline-offset-2 inline-flex items-center gap-1">
              <Mail className="size-3.5" /> support@grandhr.in
            </a>{' '}
            with details and we'll acknowledge within 48 hours. Please don't access other
            customers' data while testing.
          </p>
        </div>

        <p className="mt-10 text-xs text-muted-foreground">
          Questions about our security practices? Ask us anything at support@grandhr.in —
          see also our <Link className="underline underline-offset-2" to="/privacy-policy">privacy policy</Link> and{' '}
          <Link className="underline underline-offset-2" to="/terms-of-service">terms of service</Link>.
        </p>
      </div>
    </div>
  );
}
