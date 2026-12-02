import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch } from "@/app/store";
import { register } from "../authSlice";
import { safeRedirectPath } from "../redirect";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { AuthCard, FormError } from "../components/AuthCard";
import { getErrorMessage } from "@/services/api";

export function RegisterPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) return setError("Please enter your name.");
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    setBusy(true);
    try {
      await dispatch(register({ ...form, name: form.name.trim(), email: form.email.trim() })).unwrap();
      navigate(safeRedirectPath(from), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="Start planning work that connects to real code."
      footer={<>Already have an account? <Link to="/login" state={{ from }} className="font-medium text-primary hover:underline">Sign in</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <FormError message={error} />
        <Field label="Full name"><Input required autoComplete="name" value={form.name} onChange={set("name")} placeholder="Ada Lovelace" /></Field>
        <Field label="Work email"><Input type="email" required autoComplete="email" value={form.email} onChange={set("email")} placeholder="you@company.com" /></Field>
        <Field label="Password" hint="At least 8 characters."><Input type="password" required autoComplete="new-password" minLength={8} value={form.password} onChange={set("password")} /></Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Create account</Button>
      </form>
    </AuthCard>
  );
}
