import { logger } from "./logger";

const log = logger.child({ component: "env-check" });
const placeholder =
  /^(?:dev(?:elopment)?(?:-secret)?|default|secret|password|change-?me|replace-?me|your-?session-?secret)(?:[-_\s]|$)/i;

export function assertProductionEnv(
  env: Partial<NodeJS.ProcessEnv> = process.env,
) {
  if (
    env.NODE_ENV !== "production" ||
    env.NEXT_PHASE === "phase-production-build"
  ) {
    return;
  }

  const violations: string[] = [];
  if (env.RIGOUR_USE_MOCKS === "true")
    violations.push("RIGOUR_USE_MOCKS=true is not allowed");

  const secret = env.SESSION_SECRET?.trim() ?? "";
  if (secret.length < 32 || placeholder.test(secret) || /^(.)\1+$/.test(secret))
    violations.push(
      "SESSION_SECRET must be a non-placeholder secret of at least 32 characters",
    );

  if (!env.DATABASE_URL?.trim()) violations.push("DATABASE_URL is required");

  if (
    env.INTEGRATION_ENCRYPTION_KEY &&
    !/^[0-9a-f]{64}$/i.test(env.INTEGRATION_ENCRYPTION_KEY)
  )
    violations.push(
      "INTEGRATION_ENCRYPTION_KEY must be 64 hex characters when set",
    );

  if (violations.length) {
    const message = "Invalid production environment";
    log.error(message, { violations });
    throw new Error(`${message}: ${violations.join("; ")}`);
  }
}

export function assertSeedAllowed(
  env: Partial<NodeJS.ProcessEnv> = process.env,
) {
  if (env.NODE_ENV === "production" || env.RIGOUR_DEPLOYMENT_MODE === "hosted")
    throw new Error("db:seed is disabled in production and hosted mode.");
}
