import { Building2 } from "lucide-react";
import { ComingSoon } from "@/components/workspace-view";

export default function Accounts() {
  return (
    <ComingSoon
      title="Accounts"
      description="Understand each customer's work and the people behind it."
      milestone="Milestone 1"
      icon={Building2}
      items={[
        "Account health, ownership, and last field activity",
        "Customer contacts and the roles they play",
        "Implementation context and links to working documents",
      ]}
    />
  );
}
