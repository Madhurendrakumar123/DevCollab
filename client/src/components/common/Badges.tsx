import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PRIORITY_META, ROLE_LABEL, STATUS_META } from "@/utils/constants";
import type { IssuePriority, IssueStatus } from "@/types/issue.types";
import type { Role } from "@/types/user.types";

export const StatusBadge = ({ status }: { status: IssueStatus }) => (
  <Badge className={STATUS_META[status].badge}><span className={cn("h-1.5 w-1.5 rounded-full", STATUS_META[status].dot)} />{STATUS_META[status].label}</Badge>
);
export const PriorityBadge = ({ priority }: { priority: IssuePriority }) => <Badge className={PRIORITY_META[priority].badge}>{PRIORITY_META[priority].label}</Badge>;
export const RoleBadge = ({ role }: { role: Role }) => (
  <Badge className={role === "OWNER" ? "bg-primary/10 text-primary" : role === "ADMIN" ? "bg-violet-500/10 text-violet-600 dark:text-violet-300" : undefined}>{ROLE_LABEL[role]}</Badge>
);
export const LabelChip = ({ name, color }: { name: string; color: string }) => (
  <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"><span className="h-2 w-2 rounded-full" style={{ background: color }} />{name}</span>
);
