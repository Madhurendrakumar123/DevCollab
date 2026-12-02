import { useEffect } from "react";
import { Navigate, Outlet, useParams } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "@/app/store";
import { setCurrentOrg } from "@/features/organizations/organizationSlice";

/** Guards /o/:orgId/*. Non-members are sent home (the API also returns 404 for them). */
export function OrgRoute() {
  const { orgId = "" } = useParams();
  const dispatch = useAppDispatch();
  const isMember = useAppSelector((s) => s.organization.organizations.some((o) => o.id === orgId));
  useEffect(() => { if (isMember) dispatch(setCurrentOrg(orgId)); }, [isMember, orgId, dispatch]);
  if (!isMember) return <Navigate to="/" replace />;
  return <Outlet />;
}
