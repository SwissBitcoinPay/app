// scripts/staging-deploy-target.js: the commit the staging deploy exports, main's or the head of an
// open pull request of the repository (.github/workflows/deploy-staging.yml, job `target`).
// GitHub's API is faked: no test reaches the network.

declare const process: { execPath: string; env: Record<string, string | undefined> };
const { spawnSync } = jest.requireActual<{
  spawnSync(
    file: string,
    args: string[],
    options: { env: Record<string, string | undefined>; encoding: "utf8" }
  ): { status: number | null; stdout: string; stderr: string };
}>("child_process");
const fs = jest.requireActual<{
  mkdtempSync(prefix: string): string;
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");

type Target = { sha: string; pullRequest: number | null };
type FakeFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal }
) => Promise<{ status: number; json(): Promise<unknown> }>;

const {
  parsePullRequestNumber,
  pullRequestCommit,
  resolveDeployTarget,
  deploySummary,
  escapeCommandData
} = jest.requireActual<{
  parsePullRequestNumber(value: string | undefined): number | null;
  pullRequestCommit(pull: unknown, repository: string, number: number): string;
  resolveDeployTarget(env: Record<string, string | undefined>, fetch: FakeFetch): Promise<Target>;
  deploySummary(target: Target): string;
  escapeCommandData(message: string): string;
}>("../../scripts/staging-deploy-target.js");

const REPOSITORY = "SwissBitcoinPay/app";
const MAIN_SHA = "1".repeat(40);
const HEAD_SHA = "abcdef0123456789abcdef0123456789abcdef01";

/** The environment of the `target` step on a run from main. */
const env = (pullRequest?: string, ref = "refs/heads/main") => ({
  GITHUB_REF: ref,
  GITHUB_SHA: MAIN_SHA,
  GITHUB_REPOSITORY: REPOSITORY,
  GITHUB_API_URL: "https://api.github.com",
  GITHUB_TOKEN: "ghs_test",
  PULL_REQUEST: pullRequest
});

/** A pull request as GitHub's API answers it, open, both branches in the repository. */
const pull = (overrides: Record<string, unknown> = {}) => ({
  number: 42,
  state: "open",
  head: { sha: HEAD_SHA, repo: { full_name: REPOSITORY } },
  base: { repo: { full_name: REPOSITORY } },
  ...overrides
});

/** GitHub's API answering `status` with `body`, every call recorded. */
function github(status: number, body: unknown = {}) {
  const calls: { url: string; headers: Record<string, string>; signal: AbortSignal }[] = [];
  const fetch: FakeFetch = async (url, init) => {
    calls.push({ url, ...init });
    return { status, json: async () => body };
  };
  return { fetch, calls };
}

describe("the staging deploy's target", () => {
  it("is main's commit when the field is empty, without asking GitHub", async () => {
    for (const value of [undefined, ""]) {
      const api = github(200, pull());
      await expect(resolveDeployTarget(env(value), api.fetch)).resolves.toEqual({
        sha: MAIN_SHA,
        pullRequest: null
      });
      expect(api.calls).toEqual([]);
    }
  });

  it("is the head commit of an open pull request of the repository", async () => {
    const api = github(200, pull());
    await expect(resolveDeployTarget(env("42"), api.fetch)).resolves.toEqual({
      sha: HEAD_SHA,
      pullRequest: 42
    });
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0].url).toBe(`https://api.github.com/repos/${REPOSITORY}/pulls/42`);
    expect(api.calls[0].headers).toEqual({
      Accept: "application/vnd.github+json",
      Authorization: "Bearer ghs_test",
      "User-Agent": "sattle.me-deploy-staging"
    });
    expect(api.calls[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("asks GitHub's API at the runner's address, or github.com's without one", async () => {
    const api = github(200, pull());
    await resolveDeployTarget({ ...env("7"), GITHUB_API_URL: undefined }, api.fetch);
    expect(api.calls[0].url).toBe(`https://api.github.com/repos/${REPOSITORY}/pulls/7`);
  });

  // workflow_dispatch can run another branch's copy of the workflow: it never deploys.
  it("refuses any ref but main, without asking GitHub", async () => {
    for (const value of [undefined, "42"]) {
      const api = github(200, pull());
      await expect(
        resolveDeployTarget(env(value, "refs/heads/sat-8-feature"), api.fetch)
      ).rejects.toThrow(
        "Deploy staging runs from main only. To test a pull request, run this workflow from main and give the pull request's number."
      );
      expect(api.calls).toEqual([]);
    }
  });

  // The value goes into the API's URL: only digits, exactly as typed.
  it("refuses a value that is not a pull request number, without asking GitHub", async () => {
    for (const value of ["12a", " 12", "12 ", "0", "-1", "+1", "1e3", "0x1f", "12/../x", "1.0"]) {
      const api = github(200, pull());
      await expect(resolveDeployTarget(env(value), api.fetch)).rejects.toThrow(
        `${JSON.stringify(value)} is not a pull request number.`
      );
      expect(api.calls).toEqual([]);
    }
    expect(() => parsePullRequestNumber("12345678901")).toThrow("is not a pull request number");
    expect(parsePullRequestNumber("1234567890")).toBe(1234567890);
  });

  it("keeps a refused value on one line of the run's log", () => {
    expect(() => parsePullRequestNumber("1\n::warning::x")).toThrow(
      '"1\\n::warning::x" is not a pull request number.'
    );
  });

  it("refuses a pull request from a fork, its fork deleted too", async () => {
    const message =
      "Pull request #42 comes from a fork: only a branch of SwissBitcoinPay/app can be deployed to staging.";
    for (const overrides of [
      { head: { sha: HEAD_SHA, repo: { full_name: "someone/app" } } },
      { head: { sha: HEAD_SHA, repo: null } },
      { head: { sha: HEAD_SHA } },
      { base: { repo: { full_name: "someone/app" } } }
    ]) {
      await expect(
        resolveDeployTarget(env("42"), github(200, pull(overrides)).fetch)
      ).rejects.toThrow(message);
    }
  });

  // GitHub's API names a merged pull request "closed" too.
  it("refuses a pull request that is not open", async () => {
    for (const state of ["closed", undefined]) {
      await expect(
        resolveDeployTarget(env("42"), github(200, pull({ state })).fetch)
      ).rejects.toThrow("Pull request #42 is not open.");
    }
  });

  it("refuses a pull request whose head is not a full commit hash", async () => {
    for (const sha of [undefined, "abc", HEAD_SHA.toUpperCase(), `${HEAD_SHA}\nsha=${MAIN_SHA}`]) {
      const answer = pull({ head: { sha, repo: { full_name: REPOSITORY } } });
      await expect(resolveDeployTarget(env("42"), github(200, answer).fetch)).rejects.toThrow(
        "Pull request #42 has no valid head commit."
      );
    }
  });

  it("tells a pull request that does not exist from an API that fails", async () => {
    await expect(resolveDeployTarget(env("42"), github(404).fetch)).rejects.toThrow(
      "Pull request #42 does not exist."
    );
    await expect(resolveDeployTarget(env("42"), github(500).fetch)).rejects.toThrow(
      "GitHub's API answered 500 for pull request #42."
    );
    const down: FakeFetch = async () => {
      throw new Error("The operation was aborted due to timeout");
    };
    await expect(resolveDeployTarget(env("42"), down)).rejects.toThrow(
      "GitHub's API did not answer for pull request #42: The operation was aborted due to timeout"
    );
  });

  it("checks the answer itself, apart from the request", () => {
    expect(pullRequestCommit(pull(), REPOSITORY, 42)).toBe(HEAD_SHA);
    expect(() => pullRequestCommit(null, REPOSITORY, 42)).toThrow("Pull request #42 is not open.");
  });

  it("refuses a main commit that is not a full commit hash", async () => {
    await expect(
      resolveDeployTarget({ ...env(""), GITHUB_SHA: "main" }, github(200).fetch)
    ).rejects.toThrow("GITHUB_SHA is not a commit.");
  });
});

describe("the staging deploy's summary", () => {
  it("says what the run deploys, and for a pull request how to put main back", () => {
    expect(deploySummary({ sha: MAIN_SHA, pullRequest: null })).toBe(
      `Deploying to staging: main, commit ${MAIN_SHA}.`
    );
    expect(deploySummary({ sha: HEAD_SHA, pullRequest: 42 })).toBe(
      `Deploying to the staging web app: pull request #42, commit ${HEAD_SHA}. The Android and ` +
        "iOS apps keep following main. To put main back on staging, run this workflow from main with the field left empty."
    );
  });

  // `::error::<message>`: a line break would end the command and start another one.
  it("writes an error on a single workflow command line", () => {
    expect(escapeCommandData("100%\r\n::add-mask::x")).toBe("100%25%0D%0A::add-mask::x");
  });
});

// Run as the workflow runs it: a Node process, its outputs in the files GitHub reads. Only cases
// that never reach GitHub's API.
describe("the staging deploy's target step", () => {
  function run(extra: Record<string, string | undefined>) {
    const directory = fs.mkdtempSync(join(tmpdir(), "staging-deploy-target-"));
    const output = join(directory, "output");
    const summary = join(directory, "summary");
    const result = spawnSync(process.execPath, ["scripts/staging-deploy-target.js"], {
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
        ...extra
      },
      encoding: "utf8"
    });
    const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
    return { ...result, output: read(output), summary: read(summary) };
  }

  it("hands main's commit to the export, and says so in the run's summary", () => {
    const result = run(env(""));
    expect(result.status).toBe(0);
    expect(result.output).toBe(`sha=${MAIN_SHA}\n`);
    expect(result.summary).toBe(`Deploying to staging: main, commit ${MAIN_SHA}.\n`);
    expect(result.stdout + result.stderr).not.toContain("ghs_test");
  });

  it("fails with the reason as the run's error, handing nothing on", () => {
    const result = run(env("42", "refs/heads/sat-8-feature"));
    expect(result.status).toBe(1);
    expect(result.stdout).toBe(
      "::error::Deploy staging runs from main only. To test a pull request, run this workflow from main and give the pull request's number.\n"
    );
    expect(result.output).toBe("");
    expect(result.summary).toBe("");

    const refused = run(env("1\n::warning::x"));
    expect(refused.status).toBe(1);
    expect(refused.stdout).toBe('::error::"1\\n::warning::x" is not a pull request number.\n');
    expect(refused.stdout + refused.stderr).not.toContain("ghs_test");
  });
});
