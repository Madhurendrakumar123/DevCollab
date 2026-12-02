import { useParams } from "react-router-dom";
import { IssueDetails } from "../components/IssueDetails";
import { useOrg } from "@/hooks/useOrg";

export function IssueDetailPage() {
  const { issueId = "" } = useParams();
  const { orgId } = useOrg();
  return <IssueDetails key={issueId} orgId={orgId} issueId={issueId} />;
}
