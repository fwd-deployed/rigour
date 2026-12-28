import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";

function runSeed(dotenv: string, deploymentMode?: string) {
  const cwd = mkdtempSync(join(tmpdir(), "rigour-seed-env-"));
  try {
    writeFileSync(join(cwd, ".env.local"), "RIGOUR_DEPLOYMENT_MODE=hosted\n");
    writeFileSync(join(cwd, ".env"), dotenv);
    return spawnSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href,
        fileURLToPath(new URL("./seed-cli.ts", import.meta.url)),
      ],
      {
        cwd,
        encoding: "utf8",
        timeout: 5000,
        env: {
          ...process.env,
          NODE_ENV: "development",
          RIGOUR_DEPLOYMENT_MODE: deploymentMode,
          DATABASE_URL: undefined,
          DATABASE_MIGRATION_URL: undefined,
          TSX_TSCONFIG_PATH: fileURLToPath(
            new URL("../../tsconfig.json", import.meta.url),
          ),
        },
      },
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

it("refuses to seed when .env.local sets hosted mode and .env supplies the database URL", () => {
  const result = runSeed(
    "RIGOUR_DEPLOYMENT_MODE=self_hosted\nDATABASE_URL=postgresql://127.0.0.1:1/rigour\n",
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("db:seed is disabled");
});

it("keeps the shell environment ahead of both env files", () => {
  const result = runSeed("RIGOUR_DEPLOYMENT_MODE=hosted\n", "self_hosted");
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Set DATABASE_MIGRATION_URL or DATABASE_URL");
});
