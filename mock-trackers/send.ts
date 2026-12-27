import {
  githubMerged,
  githubRequest,
  linearDone,
  linearRequest,
} from "./fixtures";

const appUrl = process.env.APP_URL || "http://127.0.0.1:3000";
const linear = /^https:\/\/linear\.app\/[^/]+\/issue\/[^/]+/;
const github = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/;

async function main() {
  const [url = "", title] = process.argv.slice(2);
  const isLinear = linear.test(url);
  if (!isLinear && !github.test(url)) {
    throw new Error(
      "Usage: npm run tracker:mock -- <Linear issue URL | GitHub pull request URL> [title]",
    );
  }
  const variable = isLinear ? "LINEAR_WEBHOOK_SECRET" : "GITHUB_WEBHOOK_SECRET";
  const secret = process.env[variable];
  if (!secret) throw new Error(`Set ${variable} to the value the app uses.`);
  const { path, ...init } = isLinear
    ? linearRequest(linearDone(url, title), secret)
    : githubRequest(githubMerged(url, title), secret);
  const response = await fetch(new URL(path, appUrl), {
    method: "POST",
    ...init,
  });
  console.log(`${response.status} ${await response.text()}`);
  if (!response.ok) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Delivery failed.");
  process.exitCode = 1;
});
