import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Building2, Mail } from 'lucide-react';

import { AuthShell } from '../../components/shared/AuthShell';
import { Button } from '../../components/ui/button';

/**
 * Public employee self-registration is closed: employee accounts are created
 * by the company's HR team. This page explains that and routes visitors to
 * the two valid paths (sign in, or register a company).
 */
export default function RegisterClosed() {
  return (
    <AuthShell
      title="Accounts are created by your HR team"
      subtitle="GrandHR workspaces are managed per company — your HR admin sends you an invite with your sign-in details."
      variant="minimal"
    >
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-display font-bold">Looking to join GrandHR?</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Employee accounts can&apos;t be self-registered. Here&apos;s how to get in:
          </p>
        </div>

        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-border/60 p-4">
            <Mail className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <p className="font-medium">Your company already uses GrandHR</p>
              <p className="text-sm text-muted-foreground">
                Ask your HR team for an invite — they&apos;ll email your login and a temporary
                password.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-border/60 p-4">
            <Building2 className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <p className="font-medium">You want GrandHR for your company</p>
              <p className="text-sm text-muted-foreground">
                Register your company in a few minutes — you&apos;ll become its admin and can
                invite your whole team.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button asChild className="flex-1">
            <Link to="/hr/company-onboarding">
              Register your company <ArrowRight className="ml-2 size-4" />
            </Link>
          </Button>
          <Button asChild variant="outline" className="flex-1">
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}
