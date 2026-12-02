import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle } from "lucide-react";
import { authApi } from "../authApi";
import { useAppDispatch, useAppSelector } from "@/app/store";
import { loadMe } from "../authSlice";
import { AuthCard } from "../components/AuthCard";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/services/api";

export function VerifyEmailPage() {
  const token = useSearchParams()[0].get("token");
  const dispatch = useAppDispatch();
  const signedIn = useAppSelector((s) => s.auth.status === "authenticated");
  const ran = useRef(false); // verification tokens are single-use; never fire twice (StrictMode)
  const [state, setState] = useState<"pending" | "ok" | "error">(token ? "pending" : "error");
  const [message, setMessage] = useState(token ? "" : "This link is missing its token.");

  useEffect(() => {
    if (!token || ran.current) return;
    ran.current = true;
    authApi.verifyEmail(token)
      .then(() => { setState("ok"); if (signedIn) dispatch(loadMe()); })
      .catch((e) => { setState("error"); setMessage(getErrorMessage(e)); });
  }, [token, signedIn, dispatch]);

  return (
    <AuthCard title="Email verification">
      {state === "pending" && <LoadingSpinner label="Verifying…" />}
      {state === "ok" && (
        <div className="space-y-4"><div className="flex items-center gap-2 text-success"><CheckCircle2 className="h-5 w-5" />Your email is verified.</div><Button asChild><Link to="/">Continue to DevCollab</Link></Button></div>
      )}
      {state === "error" && (
        <div className="space-y-4"><div className="flex items-center gap-2 text-destructive"><XCircle className="h-5 w-5" />{message || "Verification failed."}</div><Button asChild variant="outline"><Link to="/">Go to DevCollab</Link></Button></div>
      )}
    </AuthCard>
  );
}
