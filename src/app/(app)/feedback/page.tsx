import { ProductFeedbackIcon } from "@/components/icons";
import { ComingSoon } from "@/components/workspace-view";

export default function Feedback() {
  return (
    <ComingSoon
      title="Product Feedback"
      description="Bring recurring patterns from the field back to the product team."
      milestone="Milestone 3"
      icon={ProductFeedbackIcon}
      items={[
        "Product feedback grouped by shared tags and affected accounts",
        "Filters for status and feedback themes",
        "Markdown digest for product review",
      ]}
    />
  );
}
