import { Card } from "@/components/ui/card";

export function TrackerCard({
  mode,
  trackers,
}: {
  mode: "mock" | "live";
  trackers: { name: string; path: string; configured: boolean }[];
}) {
  return (
    <Card className="mt-6 p-5">
      <h2 className="font-display text-lg font-semibold">
        Linear &amp; GitHub
      </h2>
      <p className="mt-1.5 text-sm text-muted-foreground">
        A completed Linear issue or merged GitHub pull request marks every ask
        that links to it as Done.{" "}
        {mode === "mock"
          ? "Mock mode: status changes made in Rigour are only logged."
          : "Live mode: status changes made in Rigour are sent to the tracker."}
      </p>
      <dl className="mt-4 space-y-2 text-sm">
        {trackers.map(({ name, path, configured }) => (
          <div key={name} className="flex flex-wrap items-center gap-x-3">
            <dt className="font-medium">{name}</dt>
            <dd className="text-muted-foreground">
              <code>{path}</code>,{" "}
              {configured ? "webhook ready" : "webhook secret not set"}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
