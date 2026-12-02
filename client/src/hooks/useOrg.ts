import { useParams } from "react-router-dom";
import { useAppSelector } from "@/app/store";
import { atLeast } from "@/utils/constants";
import type { Role } from "@/types/user.types";

/** The organization from the /o/:orgId URL plus the caller's role in it. */
export function useOrg() {
  const { orgId = "" } = useParams();
  const org = useAppSelector((s) => s.organization.organizations.find((o) => o.id === orgId));
  const role: Role = org?.role ?? "VIEWER";
  return { orgId, org, role, can: (min: Role) => atLeast(role, min) };
}
