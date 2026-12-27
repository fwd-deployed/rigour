// Shapes follow https://docs.slack.dev/reference (Web API and Events API).
export const teamId = "T0MOCK001";
export const externalTeamId = "T0ACME001";
export const botUserId = "U0BOT00001";
export const botToken = "xoxb-mock-0000000000";
export const appId = "A0MOCK001";

export const users = [
  {
    id: "U0FDE00001",
    team_id: teamId,
    name: "fiona",
    real_name: "Fiona Field",
    profile: { display_name: "Fiona", email: "fiona@example.test" },
  },
  {
    id: "U0FDE00002",
    team_id: teamId,
    name: "maya",
    real_name: "Maya Chen",
    profile: { display_name: "Maya", email: "maya@rigour.example" },
  },
  {
    id: "U0CUST0001",
    team_id: externalTeamId,
    name: "casey",
    real_name: "Casey Customer",
    profile: { display_name: "Casey" },
  },
];

export const channels = [
  { id: "C0ACME0001", name: "ext-acme", is_private: false, shared: true },
  { id: "C0BETA0001", name: "ext-beta", is_private: false, shared: true },
  { id: "G0DEAL0001", name: "acme-internal", is_private: true, shared: false },
];

export type MockMessage = {
  channel: string;
  user: string;
  text: string;
  ts: string;
  thread_ts?: string;
  metadata?: { event_type: string };
};

// A thread that already exists when a channel is first mapped.
export function seedMessages(now = Date.now()): MockMessage[] {
  const root = `${Math.floor(now / 1000) - 3600}.000100`;
  return [
    {
      channel: "C0ACME0001",
      user: "U0CUST0001",
      text: "SSO login is failing for our <https://acme.example|staging> users",
      ts: root,
      thread_ts: root,
    },
    {
      channel: "C0ACME0001",
      user: "U0FDE00001",
      text: "Looking into it now <@U0CUST0001>",
      ts: `${Math.floor(now / 1000) - 3500}.000200`,
      thread_ts: root,
    },
  ];
}
