export const healthValues = ["Green", "Yellow", "Red"] as const;
export const tierValues = ["Enterprise", "Mid-Market", "Startup"] as const;

export type Health = (typeof healthValues)[number];
export type Tier = (typeof tierValues)[number];

export type AccountOwner = { id: string; name: string };
export type AccountFilters = {
  health?: Health;
  tier?: Tier;
  owner?: string;
  q?: string;
};
export type AccountFields = {
  name: string;
  domain: string | null;
  tier: Tier;
  health: Health;
  arr: number | null;
  fdeOwnerId: string;
  partnerOwner: string | null;
  slackChannelUrl: string | null;
  docsUrl: string | null;
  environmentNotes: string | null;
};

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function isUuid(value: string) {
  return uuid.test(value);
}

const dayMs = 86400000;
const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const currencyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function formatArr(arr: number | null) {
  return arr === null ? "—" : currencyFormat.format(arr);
}

export function describeActivity(value: Date | null, now = Date.now()) {
  if (!value || !Number.isFinite(value.getTime())) {
    return { label: "No activity yet", date: null, quiet: false };
  }
  const elapsed = now - value.getTime();
  const days = Math.floor(elapsed / dayMs);
  return {
    label:
      days >= 1
        ? `${days} ${days === 1 ? "day" : "days"} ago`
        : elapsed >= 0
          ? "Today"
          : dateFormat.format(value),
    date: dateFormat.format(value),
    quiet: elapsed > 7 * dayMs,
  };
}
