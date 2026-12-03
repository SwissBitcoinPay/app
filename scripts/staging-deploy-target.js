// The commit the staging deploy exports (.github/workflows/deploy-staging.yml, job `target`):
// main's, or the head of an open pull request of this repository when the workflow is run by hand
// from main with its number (input `pr`). Only the export job checks that commit out, without any
// token; the jobs that hold the Expo token run main's code only.
//
//   GITHUB_REF=refs/heads/main GITHUB_SHA=… GITHUB_REPOSITORY=owner/name GITHUB_TOKEN=…
//   PULL_REQUEST=<number or empty> node scripts/staging-deploy-target.js
//
// Writes `sha=<commit>` to $GITHUB_OUTPUT (stdout without it) and one sentence to
// $GITHUB_STEP_SUMMARY. Fails, and the run deploys nothing, on a ref other than main, a value that
// is not a pull request number, or a pull request that is not open or comes from a fork. The token
// is sent to GitHub's API only, never written. Needs Node.js only: no package.
const fs = require("node:fs");

const MAIN = "refs/heads/main";

/** A pull request number as the input must hold it: digits only, no sign, space nor exponent. */
const PULL_REQUEST_NUMBER = /^[1-9][0-9]{0,9}$/;

/** A full commit hash, as GitHub's API names a pull request's head. */
const COMMIT = /^[0-9a-f]{40}$/;

/** How long GitHub's API has to answer, in milliseconds. */
const API_TIMEOUT_MS = 20_000;

/** The pull request number of the input, or null when it is empty. Throws on any other value. */
function parsePullRequestNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  // JSON.stringify quotes the value and escapes its line breaks: it stays on one log line.
  if (!PULL_REQUEST_NUMBER.test(value)) {
    throw new Error(`${JSON.stringify(String(value))} is not a pull request number.`);
  }
  return Number(value);
}

/**
 * The head commit of `pull` (an answer of GitHub's API, GET /repos/{repository}/pulls/{number}),
 * when it is open and both its branches are in `repository`. Throws otherwise: a deleted fork
 * (`head.repo` null) counts as a fork.
 */
function pullRequestCommit(pull, repository, number) {
  if (pull?.state !== "open") throw new Error(`Pull request #${number} is not open.`);
  if (pull.head?.repo?.full_name !== repository || pull.base?.repo?.full_name !== repository) {
    throw new Error(
      `Pull request #${number} comes from a fork: only a branch of ${repository} can be deployed to staging.`
    );
  }
  const sha = pull.head?.sha;
  if (typeof sha !== "string" || !COMMIT.test(sha)) {
    throw new Error(`Pull request #${number} has no valid head commit.`);
  }
  return sha;
}

/**
 * What the run deploys: `{ sha, pullRequest }`, `pullRequest` null for main. Reads GitHub's API
 * for a pull request only, never for main nor for a value it refuses.
 */
async function resolveDeployTarget(env, fetchImpl = fetch) {
  if (env.GITHUB_REF !== MAIN) {
    throw new Error(
      "Deploy staging runs from main only. To test a pull request, run this workflow from main and give the pull request's number."
    );
  }
  const number = parsePullRequestNumber(env.PULL_REQUEST);
  if (number === null) {
    if (!COMMIT.test(env.GITHUB_SHA ?? "")) throw new Error("GITHUB_SHA is not a commit.");
    return { sha: env.GITHUB_SHA, pullRequest: null };
  }
  if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is not set.");
  const api = env.GITHUB_API_URL ?? "https://api.github.com";
  let answer;
  try {
    answer = await fetchImpl(`${api}/repos/${env.GITHUB_REPOSITORY}/pulls/${number}`, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        // GitHub's API refuses a request without one.
        "User-Agent": "sattle.me-deploy-staging"
      },
      signal: AbortSignal.timeout(API_TIMEOUT_MS)
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`GitHub's API did not answer for pull request #${number}: ${reason}`);
  }
  if (answer.status === 404) throw new Error(`Pull request #${number} does not exist.`);
  if (answer.status !== 200) {
    throw new Error(`GitHub's API answered ${answer.status} for pull request #${number}.`);
  }
  const sha = pullRequestCommit(await answer.json(), env.GITHUB_REPOSITORY, number);
  return { sha, pullRequest: number };
}

/**
 * The run's summary, written before the export: what the run deploys to staging, and for a pull
 * request, how to put main back. A failed export or deploy leaves staging as it was (the run fails).
 */
function deploySummary({ sha, pullRequest }) {
  if (pullRequest === null) return `Deploying to staging: main, commit ${sha}.`;
  return (
    `Deploying to the staging web app: pull request #${pullRequest}, commit ${sha}. ` +
    "The Android and iOS apps keep following main. " +
    "To put main back on staging, run this workflow from main with the field left empty."
  );
}

/**
 * A message as a workflow command's data (GitHub's @actions/core, escapeData): a line break would
 * end the command and start a line the runner reads as another one.
 */
function escapeCommandData(message) {
  return message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

async function main() {
  try {
    const target = await resolveDeployTarget(process.env);
    const output = `sha=${target.sha}\n`;
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, output);
    else process.stdout.write(output);
    const summary = deploySummary(target);
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`::error::${escapeCommandData(message)}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  parsePullRequestNumber,
  pullRequestCommit,
  resolveDeployTarget,
  deploySummary,
  escapeCommandData
};
