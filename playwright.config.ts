import { defineConfig, devices } from "@playwright/test";

const origin = "http://127.0.0.1:3022";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: origin,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "onboarding", testMatch: /onboarding\.setup\.ts$/ },
    {
      name: "chromium",
      testMatch: /\.spec\.ts$/,
      dependencies: ["onboarding"],
    },
  ],
  webServer: {
    command: "node --import tsx e2e/start-server.ts",
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 8_000 },
  },
});
