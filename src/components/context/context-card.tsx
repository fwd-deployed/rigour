import { Card } from "@/components/ui/card";
import { IndexButton } from "./index-button";

export function ContextCard({
  canEdit,
  mode,
  minutes,
}: {
  canEdit: boolean;
  mode: "mock" | "live";
  minutes: number;
}) {
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Docs and repo context</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Indexes repository docs, Markdown URLs, and deployment topology for
        search on each account&apos;s Context tab.{" "}
        {mode === "mock"
          ? "Mock mode: serves built-in fixtures only."
          : "Live mode: reads GitHub and Markdown URLs."}{" "}
        {minutes > 0
          ? `Scheduled every ${minutes} minutes.`
          : "No schedule set."}
      </p>
      {canEdit && <IndexButton label="Index all accounts" />}
    </Card>
  );
}
