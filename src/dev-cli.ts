import { spawn } from "node:child_process";
import { loadEnvConfig } from "@next/env";

const next = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", ...process.argv.slice(2)],
  {
    stdio: "inherit",
  },
);
loadEnvConfig(process.cwd(), true);
const worker = process.env.DATABASE_URL
  ? spawn(process.execPath, ["--import", "tsx", "src/worker-cli.ts"], {
      stdio: "inherit",
    })
  : undefined;

const stop = () => {
  next.kill("SIGTERM");
  worker?.kill("SIGTERM");
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
next.once("error", (cause) => {
  console.error(cause.message);
  process.exitCode = 1;
  stop();
});
next.once("exit", (code) => {
  process.exitCode = code ?? 0;
  worker?.kill("SIGTERM");
});
worker?.once("error", (cause) => console.error(cause.message));
