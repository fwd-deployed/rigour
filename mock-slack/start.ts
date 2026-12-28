import { createSlackMock } from "./server";

const port = Number(process.env.SLACK_MOCK_PORT) || 3030;
const appUrl = process.env.APP_URL || "http://127.0.0.1:3000";
const signingSecret = process.env.SLACK_SIGNING_SECRET;

if (!signingSecret) {
  console.error("Set SLACK_SIGNING_SECRET to the value the app uses.");
  process.exit(1);
}

const tokenRotation = process.env.SLACK_MOCK_TOKEN_ROTATION === "true";

createSlackMock({ appUrl, signingSecret, tokenRotation }).listen(
  port,
  "127.0.0.1",
  () => {
    console.log(`Mock Slack: http://127.0.0.1:${port} (events to ${appUrl})`);
  },
);
