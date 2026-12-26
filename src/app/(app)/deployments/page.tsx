import { DeploymentsIcon } from "@/components/icons";
import { ComingSoon } from "@/components/workspace-view";

export default function Deployments() {
  return (
    <ComingSoon
      title="Deployments"
      description="Follow implementations from scoped work through production handover."
      milestone="Milestone 1"
      icon={DeploymentsIcon}
      items={[
        "Deployment stages and target go-live dates",
        "Success criteria, compliance notes, and integration commitments",
        "Links to repositories and project trackers",
      ]}
    />
  );
}
