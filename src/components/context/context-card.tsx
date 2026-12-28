import { SyncControl } from "@/components/integrations/sync-control";
import { Card } from "@/components/ui/card";
import type { SyncHealth } from "@/lib/job-store";

export function ContextCard({
  canEdit,
  mode,
  minutes,
  health,
}: {
  canEdit: boolean;
  mode: "mock" | "live";
  minutes: number;
  health?: SyncHealth;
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
      <SyncControl
        integrationKey="context_index"
        initial={health}
        label="Index all accounts"
        canEdit={canEdit}
      />
    </Card>
  );
}
