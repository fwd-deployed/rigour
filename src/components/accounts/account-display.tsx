import { Badge } from "@/components/ui/badge";
import { describeActivity, type Health } from "@/lib/accounts";

const variants = {
  Yellow: "warning",
  Red: "danger",
} as const;

export function HealthStatus({ health }: { health: Health }) {
  if (health === "Green") {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <span aria-hidden className="size-1.5 rounded-full bg-rigour-fern" />
        {health}
      </span>
    );
  }
  return (
    <Badge variant={variants[health]}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {health}
    </Badge>
  );
}

export function AccountActivity({
  value,
  emphasizeQuiet = true,
}: {
  value: Date | null;
  emphasizeQuiet?: boolean;
}) {
  const activity = describeActivity(value);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {activity.quiet && emphasizeQuiet && (
        <Badge variant="warning">Quiet</Badge>
      )}
      {activity.date && value ? (
        <time
          data-tooltip={activity.date}
          dateTime={value.toISOString()}
          tabIndex={0}
          aria-label={activity.date}
        >
          {activity.label}
        </time>
      ) : (
        <span className="text-muted-foreground">{activity.label}</span>
      )}
      {activity.quiet && !emphasizeQuiet && (
        <span className="text-muted-foreground">Quiet</span>
      )}
    </div>
  );
}
