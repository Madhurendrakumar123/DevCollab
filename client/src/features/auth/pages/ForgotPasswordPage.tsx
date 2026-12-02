import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { MailCheck } from "lucide-react";
import { authApi } from "../authApi";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { AuthCard, FormError } from "../components/AuthCard";
import { getErrorMessage } from "@/services/api";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try { await authApi.forgotPassword(email.trim()); setSent(true); }
    catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  }

  if (sent) {
    return (
      <AuthCard title="Check your inbox" footer={<Link to="/login" className="font-medium text-primary hover:underline">Back to sign in</Link>}>
        <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-4 text-sm">
          <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <p>If an account exists for <strong>{email}</strong>, we’ve sent a link to reset your password. It expires in one hour.</p>
        </div>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your email and we’ll send you a reset link." footer={<Link to="/login" className="font-medium text-primary hover:underline">Back to sign in</Link>}>
      <form onSubmit={onSubmit} className="space-y-4">
        <FormError message={error} />
        <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Send reset link</Button>
      </form>
    </AuthCard>
  );
}
