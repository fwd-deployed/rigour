import { Badge } from "@/components/ui/badge";
import { describeActivity, type Health } from "@/lib/accounts";

const variants = {
  Green: "success",
  Yellow: "warning",
  Red: "danger",
} as const;

export function HealthBadge({ health }: { health: Health }) {
  return (
    <Badge variant={variants[health]}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {health}
    </Badge>
  );
}

export function AccountActivity({ value }: { value: Date | null }) {
  const activity = describeActivity(value);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {activity.date && value ? (
        <time title={activity.date} dateTime={value.toISOString()}>
          {activity.label}
        </time>
      ) : (
        <span className="text-muted-foreground">{activity.label}</span>
      )}
      {activity.quiet && <Badge variant="warning">Quiet</Badge>}
    </div>
  );
}
