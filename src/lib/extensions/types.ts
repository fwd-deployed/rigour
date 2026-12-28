import type { AiConfig } from "../ai/config";

export type Decision = { allowed: true } | { allowed: false; reason: string };

export type Feature = "sso" | "audit_export" | "mcp" | "managed_ai";

export interface EntitlementsProvider {
  isFeatureEnabled(workspaceId: string, feature: Feature): Promise<boolean>;
  /** Whether the workspace may add one more member. */
  checkSeatLimit(workspaceId: string): Promise<Decision>;
  /** Whether the workspace may connect one more integration. */
  checkIntegrationLimit(workspaceId: string): Promise<Decision>;
}

export interface AuthExtensionProvider {
  /** The single sign-on rule for an email address, or null when none applies. */
  ssoFor(
    email: string,
  ): Promise<{ signInUrl: string; enforced: boolean } | null>;
  requiresEmailVerification(): boolean;
}

export type AiUsage = {
  kind: "llm" | "embeddings";
  provider: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
};

export interface AiProviderExtension {
  /** Replaces providers, models or keys before a request is dispatched. */
  resolveConfig(workspaceId: string, config: AiConfig): Promise<AiConfig>;
  /** Checked before dispatch, so a capped workspace makes no request. */
  authorize(workspaceId: string, kind: AiUsage["kind"]): Promise<Decision>;
  recordUsage(workspaceId: string, usage: AiUsage): Promise<void>;
}

export type OAuthProvider =
  "slack" | "linear" | "github" | "google_calendar" | "google_signin";

export type OAuthAppConfig = {
  clientId?: string;
  clientSecret?: string;
  /** Verifies the provider's webhooks. */
  signingSecret?: string;
  /** GitHub App ID, private key (PEM) and URL slug. */
  appId?: string;
  privateKey?: string;
  appSlug?: string;
};

export interface OAuthConfigProvider {
  /** Null when no app is configured for the provider. */
  getConfig(provider: OAuthProvider): Promise<OAuthAppConfig | null>;
}

export type AuditEvent = {
  action: string;
  workspaceId?: string;
  actorId?: string;
  target?: string;
  /** Must not contain secrets or customer content. */
  metadata?: Record<string, unknown>;
};

export interface AuditSink {
  record(event: AuditEvent): Promise<void>;
}

export type SettingsNavItem = { label: string; href: string };

export interface SettingsNavExtension {
  items(workspaceId: string): Promise<SettingsNavItem[]>;
}

export type Extensions = {
  entitlements: EntitlementsProvider;
  auth: AuthExtensionProvider;
  ai: AiProviderExtension;
  oauth: OAuthConfigProvider;
  audit: AuditSink;
  settingsNav: SettingsNavExtension;
};
