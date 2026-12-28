import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { withWorkspaceDb } from "@/db/workspaces";
import type { Extensions, OAuthAppConfig, OAuthProvider } from "./types";

const oauthEnv: Partial<
  Record<OAuthProvider, Partial<Record<keyof OAuthAppConfig, string>>>
> = {
  slack: {
    clientId: "SLACK_CLIENT_ID",
    clientSecret: "SLACK_CLIENT_SECRET",
    signingSecret: "SLACK_SIGNING_SECRET",
  },
  linear: {
    clientId: "LINEAR_CLIENT_ID",
    clientSecret: "LINEAR_CLIENT_SECRET",
    signingSecret: "LINEAR_WEBHOOK_SECRET",
  },
  github: {
    clientId: "GITHUB_APP_CLIENT_ID",
    clientSecret: "GITHUB_APP_CLIENT_SECRET",
    signingSecret: "GITHUB_WEBHOOK_SECRET",
    appId: "GITHUB_APP_ID",
    privateKey: "GITHUB_APP_PRIVATE_KEY",
    appSlug: "GITHUB_APP_SLUG",
  },
  google_signin: {
    clientId: "GOOGLE_SIGNIN_CLIENT_ID",
    clientSecret: "GOOGLE_SIGNIN_CLIENT_SECRET",
    signingSecret: undefined,
  },
  google_calendar: {
    clientId: "GOOGLE_CALENDAR_CLIENT_ID",
    clientSecret: "GOOGLE_CALENDAR_CLIENT_SECRET",
    signingSecret: undefined,
  },
};

export const defaultExtensions: Readonly<Extensions> = {
  entitlements: {
    isFeatureEnabled: async () => true,
    checkSeatLimit: async () => ({ allowed: true }),
    checkIntegrationLimit: async () => ({ allowed: true }),
  },
  auth: {
    ssoFor: async () => null,
    requiresEmailVerification: () => false,
  },
  ai: {
    resolveConfig: async (_workspaceId, config) => config,
    authorize: async () => ({ allowed: true }),
    recordUsage: async () => {},
  },
  oauth: {
    async getConfig(provider) {
      const config: OAuthAppConfig = {};
      for (const [field, name] of Object.entries(oauthEnv[provider] ?? {})) {
        const value = name && process.env[name];
        if (value) config[field as keyof OAuthAppConfig] = value;
      }
      return Object.keys(config).length ? config : null;
    },
  },
  audit: {
    async record(event) {
      console.log(
        JSON.stringify({
          type: "audit",
          at: new Date().toISOString(),
          ...event,
        }),
      );
      const { workspaceId, actorId, action, target, metadata } = event;
      if (workspaceId && getDb()) {
        await withWorkspaceDb(workspaceId, async (db) => {
          await db
            .insert(auditLogs)
            .values({ workspaceId, actorId, action, target, metadata });
        });
      }
    },
  },
  settingsNav: {
    items: async () => [
      { label: "Integrations", href: "/settings/integrations" },
      { label: "Team", href: "/settings/team" },
      { label: "Audit", href: "/settings/audit" },
    ],
  },
};
