import { Layers3 } from "lucide-react";
import { ComingSoon } from "@/components/workspace-view";

export default function Deployments() {
  return (
    <ComingSoon
      title="Deployments"
      description="Follow implementations from scoped work through production handover."
      milestone="Milestone 1"
      icon={Layers3}
      items={[
        "Deployment stages and target go-live dates",
        "Success criteria, compliance notes, and integration commitments",
        "Links to repositories and project trackers",
      ]}
    />
  );
}
