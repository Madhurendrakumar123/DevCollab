import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "@/app/store";
import { dismissSessionNotice, login } from "../authSlice";
import { safeRedirectPath } from "../redirect";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { AuthCard, FormError } from "../components/AuthCard";
import { getErrorMessage } from "@/services/api";

export function LoginPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sessionExpired = useAppSelector((s) => s.auth.sessionExpired);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true); dispatch(dismissSessionNotice());
    try {
      await dispatch(login({ email: email.trim(), password })).unwrap();
      navigate(safeRedirectPath(from), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Sign in to continue to your workspace."
      footer={<>New to DevCollab? <Link to="/register" state={{ from }} className="font-medium text-primary hover:underline">Create an account</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {sessionExpired && !error && <div role="status" className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">Your session has ended. Please sign in again to continue where you left off.</div>}
        <FormError message={error} />
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <div className="text-right text-sm"><Link to="/forgot-password" className="text-muted-foreground hover:text-foreground hover:underline">Forgot password?</Link></div>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Sign in</Button>
      </form>
    </AuthCard>
  );
}
