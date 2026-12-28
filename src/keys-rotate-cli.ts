import { loadEnvConfig } from "@next/env";
import { closeDatabasePools } from "./db";
import { rotateKeys } from "./lib/keys-rotate";

loadEnvConfig(process.cwd());

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((arg) => arg !== "--dry-run")) {
    console.error("Usage: npm run keys:rotate -- [--dry-run]");
    process.exitCode = 1;
    return;
  }
  try {
    const result = await rotateKeys({ dryRun: args.includes("--dry-run") });
    console.log(JSON.stringify(result));
    if (result.conflicts) {
      console.error(
        "Credentials changed during rotation. Run rotation again before retiring any keys.",
      );
      process.exitCode = 1;
    }
  } catch {
    console.error(
      "Key rotation failed. Check database access and that the configured keyring and legacy key can read all stored credentials.",
    );
    process.exitCode = 1;
  } finally {
    await closeDatabasePools();
  }
}

void main();
