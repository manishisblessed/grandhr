import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { ShieldCheck, ShieldAlert, Copy, Loader2, KeyRound } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Badge } from '../../components/ui/badge';
import { authApi } from '../../api/auth';
import { useAuth } from '../../contexts/AuthContext';

export default function SecuritySettings() {
  const { user, refreshProfile } = useAuth();
  const [enabled, setEnabled] = useState(!!user?.mfaEnabled);

  // enrolment state
  const [setup, setSetup] = useState(null); // { secret, qrDataUrl }
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [busy, setBusy] = useState(false);

  // disable state
  const [disableCode, setDisableCode] = useState('');

  const startSetup = async () => {
    setBusy(true);
    try {
      const data = await authApi.mfaSetup();
      setSetup(data);
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not start MFA setup');
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async () => {
    setBusy(true);
    try {
      const data = await authApi.mfaEnable({ code: code.trim() });
      setRecoveryCodes(data.recoveryCodes || []);
      setEnabled(true);
      setSetup(null);
      setCode('');
      await refreshProfile();
      toast.success('Two-factor authentication enabled');
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Invalid code');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await authApi.mfaDisable({ code: disableCode.trim() });
      setEnabled(false);
      setDisableCode('');
      setRecoveryCodes(null);
      await refreshProfile();
      toast.success('Two-factor authentication disabled');
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not disable MFA');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="font-display text-3xl font-bold flex items-center gap-2">
          <ShieldCheck className="size-7 text-primary" />
          Security
        </h1>
        <p className="text-muted-foreground mt-1">
          Protect your account with two-factor authentication (2FA).
        </p>
      </motion.div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Two-factor authentication</CardTitle>
              <CardDescription>
                Require a time-based code from an authenticator app at sign-in.
              </CardDescription>
            </div>
            {enabled ? (
              <Badge variant="success"><ShieldCheck className="size-3" /> Enabled</Badge>
            ) : (
              <Badge variant="outline"><ShieldAlert className="size-3" /> Disabled</Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* One-time recovery codes after enabling */}
          {recoveryCodes && (
            <div className="rounded-lg border bg-amber-500/10 border-amber-500/30 p-4">
              <p className="font-semibold text-amber-700 dark:text-amber-300 mb-2">
                Save your recovery codes
              </p>
              <p className="text-xs text-muted-foreground mb-3">
                Store these somewhere safe. Each can be used once if you lose access to your
                authenticator. They won't be shown again.
              </p>
              <div className="grid grid-cols-2 gap-2 font-mono text-sm">
                {recoveryCodes.map((rc) => (
                  <div key={rc} className="px-2 py-1 rounded bg-background border">{rc}</div>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  navigator.clipboard.writeText(recoveryCodes.join('\n'));
                  toast.success('Recovery codes copied');
                }}
              >
                <Copy className="size-4" /> Copy all
              </Button>
            </div>
          )}

          {!enabled && !setup && (
            <Button variant="gradient" onClick={startSetup} loading={busy}>
              <ShieldCheck className="size-4" /> Enable 2FA
            </Button>
          )}

          {/* Enrolment: show QR + verify */}
          {!enabled && setup && (
            <div className="space-y-4">
              <p className="text-sm">
                1. Scan this QR code with Google Authenticator, Authy, or 1Password.
              </p>
              {setup.qrDataUrl && (
                <img
                  src={setup.qrDataUrl}
                  alt="MFA QR code"
                  className="size-44 rounded-lg border bg-white p-2"
                />
              )}
              <p className="text-xs text-muted-foreground">
                Can't scan? Enter this key manually:{' '}
                <span className="font-mono">{setup.secret}</span>
              </p>
              <div className="space-y-2">
                <Label>2. Enter the 6-digit code to confirm</Label>
                <div className="flex gap-2">
                  <Input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="123456"
                    inputMode="numeric"
                    className="max-w-40 text-center tracking-widest"
                  />
                  <Button variant="gradient" onClick={confirmEnable} loading={busy}>
                    Confirm
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Disable */}
          {enabled && (
            <div className="space-y-2">
              <Label>Disable 2FA</Label>
              <p className="text-xs text-muted-foreground">
                Enter a current authenticator code (or a recovery code) to turn off 2FA.
              </p>
              <div className="flex gap-2">
                <Input
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                  placeholder="123456"
                  inputMode="numeric"
                  className="max-w-40 text-center tracking-widest"
                />
                <Button variant="destructive" onClick={disable} loading={busy}>
                  <KeyRound className="size-4" /> Disable
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
