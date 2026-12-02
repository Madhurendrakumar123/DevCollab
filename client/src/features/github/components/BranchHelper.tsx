import { useState } from "react";
import { Check, Copy, GitBranch } from "lucide-react";
import { toast } from "@/components/ui/toast";

export function BranchHelper({ branch }: { branch: string }) {
  const [copied, setCopied] = useState(false);
  const cmd = `git checkout -b ${branch}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(cmd); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { toast.error("Couldn’t access the clipboard"); }
  };
  return (
    <button onClick={copy} className="flex w-full items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-left font-mono text-xs hover:bg-muted" title="Copy command">
      <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{cmd}</span>
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5 text-muted-foreground" />}
    </button>
  );
}
