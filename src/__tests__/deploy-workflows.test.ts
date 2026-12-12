// The deploy workflows: .github/workflows/deploy-staging.yml and release-production.yml, and the
// EAS workflows they start (.eas/workflows/). What keeps the Expo tokens away from the project's
// packages, gates a release, and keeps the store's app from coming before the web app that serves
// its passkeys' files must not erode unnoticed.
// Read as text, job by job: no YAML parser is a dependency of the project.

import { IOS_APP_URL } from "@/config/app-stores";

const fs = jest.requireActual<{
  readFileSync(path: string, encoding: "utf8"): string;
  readdirSync(path: string): string[];
  existsSync(path: string): boolean;
}>("fs");
const { PUBLIC_EXPORT_VARIABLES } = jest.requireActual<{
  PUBLIC_EXPORT_VARIABLES: { name: string; required: boolean }[];
}>("../../scripts/eas-public-env.js");

/** A workflow's text without its comments, which may name what its commands must not run. */
function code(workflow: string): string {
  return workflow
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
}

/**
 * The text of each job of a workflow, by its id (the keys of `jobs:`, indented by two spaces),
 * comments left out. GitHub's ids may hold hyphens, EAS's underscores.
 */
function jobsOf(workflow: string): Record<string, string> {
  const lines = code(workflow).split("\n");
  const start = lines.indexOf("jobs:");
  const result: Record<string, string> = {};
  let current: string | null = null;
  for (const line of lines.slice(start + 1)) {
    const id = /^ {2}([a-z][a-z0-9_-]*):\s*$/.exec(line);
    if (id) {
      current = id[1];
      result[current] = "";
    } else if (current !== null) {
      result[current] += `${line}\n`;
    }
  }
  return result;
}

/** The steps of a job's text, each from its `- ` on (the job's keys before them left out). */
function stepsOf(job: string): string[] {
  return job.split(/\n {6}- /).slice(1);
}

/**
 * The environment a job's text names among its keys (4 spaces), and whether its runs record a
 * deployment: `environment: <name>` does, `environment:` then `name: <name>` and
 * `deployment: false` does not. Null without one, or with one written in another form.
 */
function environmentOf(job: string): { name: string; deployment: boolean } | null {
  const short = /^ {4}environment: ([\w-]+)$/m.exec(job);
  if (short) return { name: short[1], deployment: true };
  const long = /^ {4}environment:\n {6}name: ([\w-]+)\n {6}deployment: false\n(?! {6})/m.exec(job);
  if (long) return { name: long[1], deployment: false };
  return null;
}

/** A GitHub token's accesses to a scope, from the least to the most. */
const ACCESS = ["none", "read", "write"];

/**
 * The `permissions:` block at `indent` spaces of a text, a workflow's without its comments (0) or
 * a job's (4), as each scope's access. Null without such a block, or with one written in another
 * form (`read-all`, `write-all`, `{}`, a comment after a scope).
 */
function permissionsOf(text: string, indent: number): Record<string, string> | null {
  const pad = " ".repeat(indent);
  const block = new RegExp(
    `(?:^|\\n)${pad}permissions:\\n((?:${pad} {2}[a-z-]+: (?:none|read|write)\\n)+)(?!${pad} {2})`
  ).exec(text);
  if (!block) return null;
  return Object.fromEntries(
    block[1]
      .trimEnd()
      .split("\n")
      .map((line) => line.trim().split(": "))
  );
}

const read = (path: string) => fs.readFileSync(path, "utf8");
const staging = read(".github/workflows/deploy-staging.yml");
const release = read(".github/workflows/release-production.yml");
const easStaging = read(".eas/workflows/deploy-staging.yml");
const easRelease = read(".eas/workflows/release-production.yml");
const stagingJob = jobsOf(staging);
const releaseJob = jobsOf(release);
const easStagingJob = jobsOf(easStaging);
const easReleaseJob = jobsOf(easRelease);
type EasBuildProfile = {
  env?: Record<string, string>;
  android?: { env?: Record<string, string>; resourceClass?: string; buildArtifactPaths?: string[] };
  ios?: { env?: Record<string, string> };
  buildArtifactPaths?: string[];
};
const eas = JSON.parse(read("eas.json")) as {
  build: Record<string, EasBuildProfile>;
  submit: { production: { android: Record<string, string>; ios: Record<string, string> } };
};

/** The app's two platforms: each one has the same jobs on EAS, on its own. */
const PLATFORMS = ["android", "ios"] as const;

/** `text` matched as is in a regular expression. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What runs the project's packages (or their scripts) in a job. */
const RUNS_PACKAGES = /\bnpm (ci|install|i|run|exec|test)\b|\bnpx\b|\byarn\b|\bpnpm\b|\bbunx?\b/;

/** What hands a job a secret: a secret, or the workflow's own GitHub token. */
const HOLDS_A_SECRET = /\bsecrets\.|\bgithub\.token\b/;

describe("every GitHub workflow", () => {
  const workflows = fs
    .readdirSync(".github/workflows")
    .filter((file) => file.endsWith(".yml"))
    .map((file) => ({ file, jobs: jobsOf(read(`.github/workflows/${file}`)) }));

  // A package that reads a token can use it: a token is never where the project's packages run.
  it("never runs the project's packages in a job that holds a secret", () => {
    expect(workflows.map(({ file }) => file)).toEqual(
      expect.arrayContaining(["deploy-staging.yml", "release-production.yml"])
    );
    for (const { file, jobs } of workflows) {
      for (const [id, job] of Object.entries(jobs)) {
        if (HOLDS_A_SECRET.test(job)) {
          expect({ file, id, runsPackages: RUNS_PACKAGES.test(job) }).toEqual({
            file,
            id,
            runsPackages: false
          });
        }
      }
    }
  });

  // EAS CLI reads the project's id with the config's plugins (eas env:pull, eas deploy): where
  // the token is, without the packages, app.config.ts leaves them out. Never where packages run,
  // nor on EAS, where a config without its plugins would make another app.
  it("leaves the config's plugins out where EAS CLI runs without the packages, only there", () => {
    const flag = 'APP_CONFIG_WITHOUT_PLUGINS: "1"';
    for (const { file, jobs } of workflows) {
      for (const [id, job] of Object.entries(jobs)) {
        const readsTheConfig = /\beas (env:pull|deploy)\b/.test(job);
        expect({ file, id, flag: job.includes(flag) }).toEqual({ file, id, flag: readsTheConfig });
        if (job.includes("APP_CONFIG_WITHOUT_PLUGINS")) expect(job).not.toMatch(RUNS_PACKAGES);
      }
    }
    for (const workflow of [easStaging, easRelease]) {
      expect(workflow).not.toContain("APP_CONFIG_WITHOUT_PLUGINS");
    }
  });

  // The action raises the runner's inotify limit with sudo by default, which a runner without sudo
  // refuses (a warning on every run); no job here runs a watcher (Metro).
  it("never has expo-github-action patch the runner's watchers", () => {
    for (const { file } of workflows) {
      const text = code(read(`.github/workflows/${file}`));
      const uses = text.match(/uses: expo\/expo-github-action@/g)?.length ?? 0;
      const off = text.match(/\n {10}patch-watchers: false\n/g)?.length ?? 0;
      expect({ file, off }).toEqual({ file, off: uses });
    }
  });

  // A pull request's code deployed on staging by hand runs in main's cache scope, which every pull
  // request's CI and every release tag's run read too (deploy-staging.yml). setup-node restores
  // npm's cache by itself (package.json's devEngines names npm), expo-github-action EAS CLI: a job
  // that holds a secret would run what that code wrote there.
  it("never restores a cache in a job that holds a secret, nor npm's anywhere", () => {
    const seen = { setupNode: 0, expo: 0 };
    for (const { file, jobs } of workflows) {
      for (const [id, job] of Object.entries(jobs)) {
        for (const step of stepsOf(job)) {
          if (step.includes("uses: actions/setup-node@")) {
            seen.setupNode += 1;
            expect({
              file,
              id,
              off: /^ {10}package-manager-cache: false$/m.test(step),
              cache: /^ {10}cache:/m.test(step)
            }).toEqual({ file, id, off: true, cache: false });
          }
          if (step.includes("uses: expo/expo-github-action@")) {
            seen.expo += 1;
            // expo-cache applies to an expo-version only, which no step installs.
            expect({
              file,
              id,
              off: /^ {10}eas-cache: false$/m.test(step),
              expoCli: step.includes("expo-version")
            }).toEqual({ file, id, off: true, expoCli: false });
          }
        }
        if (HOLDS_A_SECRET.test(job)) {
          expect({ file, id, cache: job.includes("uses: actions/cache") }).toEqual({
            file,
            id,
            cache: false
          });
        }
      }
    }
    expect(seen.setupNode).toBeGreaterThan(0);
    expect(seen.expo).toBe(5);
  });

  // The CI restores a pull request's own caches, or else main's, which a pull request's code
  // deployed on staging can write: Jest would run the transformed code it finds there. A restored
  // cache is kept only when the run's own scope holds its key (own-caches, ci.yml).
  it("keeps a restored cache only when the run's own scope saved it", () => {
    let restores = 0;
    for (const { file, jobs } of workflows) {
      for (const [id, job] of Object.entries(jobs)) {
        const steps = stepsOf(job);
        steps.forEach((step, index) => {
          if (!step.includes("uses: actions/cache/restore@")) return;
          restores += 1;
          const stepId = /^ {8}id: (\S+)$/m.exec(step)?.[1];
          const path = /^ {10}path: \$\{\{ runner\.temp \}\}\/(\S+)$/m.exec(step)?.[1];
          expect(stepId).toBeDefined();
          expect(path).toBeDefined();
          expect({ file, id, check: steps[index + 1] }).toEqual({
            file,
            id,
            check: expect.stringContaining(
              `if: steps.${stepId}.outputs.cache-matched-key != ''\n` +
                "        env:\n" +
                `          MATCHED: \${{ steps.${stepId}.outputs.cache-matched-key }}\n` +
                "          OWN: ${{ needs.own-caches.outputs.keys }}\n" +
                "        run: |\n" +
                `          if ! printf '%s' "$OWN" | jq -e --arg key "$MATCHED" 'any(.[]; . == $key)' > /dev/null; then\n` +
                `            echo "Not saved by this pull request, left out: $MATCHED"\n` +
                `            rm -rf "$RUNNER_TEMP/${path}"\n` +
                "          fi"
            )
          });
          expect({
            file,
            id,
            needs: /^ {4}needs: (own-caches|\[own-caches, .+\])$/m.test(job)
          }).toEqual({ file, id, needs: true });
        });
      }
    }
    expect(restores).toBe(2);

    // The workflow's token, read-only, and gh: nothing of the repository. The run's own scope only.
    const own = jobsOf(read(".github/workflows/ci.yml"))["own-caches"];
    expect(own).toMatch(/\n {4}permissions:\n {6}actions: read\n {4}outputs:\n/);
    expect(own).toContain("GH_TOKEN: ${{ github.token }}\n");
    expect(own).toContain('"repos/$GITHUB_REPOSITORY/actions/caches?ref=$GITHUB_REF&per_page=100"');
    expect(own).not.toContain("actions/checkout");
    expect(own).not.toMatch(RUNS_PACKAGES);
    // An answer it cannot read lists nothing: every restored cache is then left out.
    expect(own).toContain('keys="[]"');
    // Called by the release, whose token it cannot get more of than the caller grants.
    expect(releaseJob.checks).toMatch(
      /\n {4}permissions:\n {6}contents: read\n {6}actions: read\n {6}pull-requests: read\n/
    );
  });

  // As a run starts, GitHub checks every job of a workflow it calls, even one an `if:` skips: a job
  // asking for more than the caller grants is invalid, and no job of the run starts. A called job
  // asks for its own `permissions:`, or else its workflow's; the caller grants its job's, or else
  // its workflow's (none <= read <= write). The caller grants what those jobs ask for, no more.
  it("grants a workflow it calls every permission its jobs ask for, no more", () => {
    const calls: string[] = [];
    for (const { file, jobs } of workflows) {
      const callerDefault = permissionsOf(code(read(`.github/workflows/${file}`)), 0);
      for (const [id, job] of Object.entries(jobs)) {
        const called = /^ {4}uses: \.\/\.github\/workflows\/(\S+\.yml)$/m.exec(job)?.[1];
        if (!called) continue;
        calls.push(`${file} ${id} ${called}`);
        const callee = read(`.github/workflows/${called}`);
        const calleeDefault = permissionsOf(code(callee), 0);
        const calleeJobs = jobsOf(callee);
        // Every `permissions:` of the called workflow is one this test reads.
        const written = code(callee).match(/^ *permissions:/gm)?.length ?? 0;
        const understood =
          (calleeDefault ? 1 : 0) +
          Object.values(calleeJobs).filter((calledJob) => permissionsOf(calledJob, 4)).length;
        expect({ called, understood }).toEqual({ called, understood: written });

        const granted = permissionsOf(job, 4) ?? callerDefault ?? {};
        const asked: Record<string, string> = {};
        for (const [calledId, calledJob] of Object.entries(calleeJobs)) {
          for (const [scope, access] of Object.entries(
            permissionsOf(calledJob, 4) ?? calleeDefault ?? {}
          )) {
            const given = granted[scope] ?? "none";
            expect({ file, id, called, calledId, scope, access, given }).toEqual({
              file,
              id,
              called,
              calledId,
              scope,
              access,
              given: ACCESS.indexOf(given) >= ACCESS.indexOf(access) ? given : `at least ${access}`
            });
            if (ACCESS.indexOf(access) > ACCESS.indexOf(asked[scope] ?? "none")) {
              asked[scope] = access;
            }
          }
        }
        // The call's own block: exactly what the called jobs ask for, never a write.
        expect({ file, id, granted: permissionsOf(job, 4) }).toEqual({ file, id, granted: asked });
        expect({ file, id, write: Object.values(asked).includes("write") }).toEqual({
          file,
          id,
          write: false
        });
      }
    }
    expect(calls).toEqual(["release-production.yml checks ci.yml"]);
  });

  it("pins every action by commit", () => {
    for (const { file } of workflows) {
      for (const [, ref] of code(read(`.github/workflows/${file}`)).matchAll(
        /uses: [^.@\s][^@\s]*@(\S+)/g
      )) {
        expect(ref).toMatch(/^[0-9a-f]{40}$/);
      }
    }
  });
});

/**
 * The jobs of a web deploy: `config` reads the export's public values with the token, the export
 * runs the packages without it, the deploy job deploys that export with the token. `environment`
 * is the one the token comes from, as `environmentOf` reads it.
 */
function expectWebDeploy(
  jobs: Record<string, string>,
  {
    environment,
    easEnvironment,
    variant,
    artifact,
    exportNeeds,
    deployJob,
    deployCommand
  }: Record<
    "easEnvironment" | "variant" | "artifact" | "exportNeeds" | "deployJob" | "deployCommand",
    string
  > & { environment: { name: string; deployment: boolean } }
) {
  // config: the token and EAS CLI, the EAS environment's values handed on as outputs.
  expect(environmentOf(jobs.config)).toEqual(environment);
  expect(jobs.config).toContain("token: ${{ secrets.EXPO_TOKEN }}");
  expect(jobs.config).toContain(`eas env:pull --environment ${easEnvironment} --path`);
  expect(jobs.config).toContain('node scripts/eas-public-env.js "$RUNNER_TEMP/eas.env"');
  expect(jobs.config).toContain('rm -f "$RUNNER_TEMP/eas.env"');

  // export-web: no secret, no environment; the packages, then the export with its files.
  const exportJob = jobs["export-web"];
  expect(exportJob).toContain(`needs: ${exportNeeds}\n`);
  expect(exportJob).not.toMatch(HOLDS_A_SECRET);
  expect(exportJob).not.toContain("environment:");
  expect(exportJob).toContain(`APP_VARIANT: ${variant}`);
  for (const { name } of PUBLIC_EXPORT_VARIABLES) {
    expect(jobs.config).toContain(`${name}: \${{ steps.values.outputs.${name} }}`);
    expect(exportJob).toContain(`${name}: \${{ needs.config.outputs.${name} }}`);
  }
  const steps = [
    "run: npm ci",
    "run: node scripts/passkey-association.js\n",
    "run: npm run export:web",
    "uses: actions/upload-artifact@"
  ].map((step) => exportJob.indexOf(step));
  expect(steps.every((index) => index >= 0)).toBe(true);
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  // The passkeys' files are in dist/.well-known/, a hidden directory.
  expect(exportJob).toMatch(
    new RegExp(`name: ${artifact}\\n {10}path: dist/\\n {10}include-hidden-files: true\\n`)
  );

  // The deploy: the token, EAS CLI and the export, its passkeys' files there.
  const deploy = jobs[deployJob];
  expect(deploy).toContain("needs: export-web");
  expect(environmentOf(deploy)).toEqual(environment);
  expect(deploy).toMatch(new RegExp(`name: ${artifact}\\n {10}path: dist\\n`));
  expect(deploy).toContain("test -f dist/.well-known/apple-app-site-association");
  expect(deploy).toContain("test -f dist/.well-known/assetlinks.json");
  expect(deploy).toContain(`${deployCommand} --export-dir dist --non-interactive`);
}

/**
 * The environment of the staging jobs that hold the token: its secret and branch restriction,
 * without a deployment record, which would list it on the repository's public page.
 */
const STAGING_ENVIRONMENT = { name: "staging", deployment: false };

describe("the staging deploy (GitHub)", () => {
  // The repository's public page lists every environment that has deployments: no staging job
  // records one, and none names its environment in a form environmentOf does not read.
  it("uses its environment without recording a deployment", () => {
    expect(
      Object.fromEntries(Object.entries(stagingJob).map(([id, job]) => [id, environmentOf(job)]))
    ).toEqual({
      target: null,
      config: STAGING_ENVIRONMENT,
      "export-web": null,
      "deploy-web": STAGING_ENVIRONMENT,
      app: STAGING_ENVIRONMENT
    });
    expect(code(staging).match(/^ +environment:/gm)).toHaveLength(3);
  });

  it("deploys the web app beside the app's update, from main only", () => {
    expect(Object.keys(stagingJob)).toEqual([
      "target",
      "config",
      "export-web",
      "deploy-web",
      "app"
    ]);
    for (const id of ["config", "app"]) {
      expect(stagingJob[id]).toContain("if: github.ref == 'refs/heads/main'");
    }
    expect(stagingJob.config).toContain("needs: target\n");
    // A pull request's code is never built nor published on EAS with the staging app's credentials.
    expect(stagingJob.app).toContain("if: github.ref == 'refs/heads/main' && !inputs.pr\n");
    // The app's update does not wait for the web app, nor the other way round.
    expect(stagingJob.app).not.toContain("needs:");
    expect(environmentOf(stagingJob.app)).toEqual(STAGING_ENVIRONMENT);
    expect(stagingJob.app).toContain(
      "eas workflow:run .eas/workflows/deploy-staging.yml --non-interactive --no-wait"
    );
  });

  it("exports the web app without any token, and deploys that export", () => {
    expectWebDeploy(stagingJob, {
      environment: STAGING_ENVIRONMENT,
      easEnvironment: "preview",
      variant: "staging",
      artifact: "web-staging",
      exportNeeds: "[target, config]",
      deployJob: "deploy-web",
      deployCommand: "eas deploy --alias staging"
    });
  });

  // A pull request's web app, run by hand from main: its commit reaches the export alone, which holds
  // no token; the jobs that hold the Expo token run main's code and keep their guards.
  it("checks a pull request's commit out where no token is, only there", () => {
    const sha = "ref: ${{ needs.target.outputs.sha }}";
    expect(code(staging).split(sha)).toHaveLength(2);
    expect(stagingJob["export-web"]).toMatch(
      new RegExp(`uses: actions/checkout@.+\\n {8}with:\\n {10}${escape(sha)}\\n`)
    );
    const withToken = Object.keys(stagingJob).filter((id) =>
      stagingJob[id].includes("secrets.EXPO_TOKEN")
    );
    expect(withToken).toEqual(["config", "deploy-web", "app"]);
    for (const id of withToken) {
      expect({ id, ref: /^ +ref:/m.test(stagingJob[id]) }).toEqual({ id, ref: false });
      expect({ id, environment: environmentOf(stagingJob[id]) }).toEqual({
        id,
        environment: STAGING_ENVIRONMENT
      });
    }
    expect(stagingJob["deploy-web"]).toContain("needs: export-web\n");
  });

  // The job that reads the pull request holds the workflow's token only, read-only, and runs
  // nothing but this repository's script with Node.
  it("finds the commit to deploy with a read-only token, in every run", () => {
    const target = stagingJob.target;
    expect(target).not.toContain("if:");
    expect(target).not.toContain("needs:");
    expect(target).not.toContain("environment:");
    expect(target).not.toContain("secrets.");
    expect(target).not.toMatch(RUNS_PACKAGES);
    expect(target).toMatch(
      /\n {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n {4}outputs:\n/
    );
    expect(target).not.toMatch(/: write\b/);
    expect(target).toContain("GITHUB_TOKEN: ${{ github.token }}\n");
    expect(target).toContain("run: node scripts/staging-deploy-target.js\n");
    expect(target).toContain("sha: ${{ steps.target.outputs.sha }}\n");
  });

  // The input is text anyone with write access types: it reaches the script through its
  // environment only, where the script checks it, never a `run:` script's text.
  it("hands the pull request's number to the script through its environment only", () => {
    expect(staging).toMatch(
      /\n {2}workflow_dispatch:\n {4}inputs:\n {6}pr:\n {8}description: .+\n {8}type: string\n {8}required: false\n/
    );
    const uses = code(staging)
      .split("\n")
      .filter((line) => line.includes("inputs."))
      .map((line) => line.trim());
    expect(uses).toEqual([
      "group: deploy-staging-${{ github.ref }}${{ inputs.pr && '-pr' || '' }}",
      "PULL_REQUEST: ${{ inputs.pr }}",
      "if: github.ref == 'refs/heads/main' && !inputs.pr"
    ]);
    expect(stagingJob.target).toMatch(
      /\n {8}env:\n {10}PULL_REQUEST: \$\{\{ inputs\.pr \}\}\n {10}GITHUB_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/staging-deploy-target\.js\n/
    );
  });

  // A push to main, or a run by hand: no event that a pull request, a comment or another workflow
  // starts.
  it("runs on a push to main or by hand only", () => {
    const triggers = /\non:\n((?: {2}.*\n|\n)*)/.exec(code(staging))?.[1] ?? "";
    expect([...triggers.matchAll(/^ {2}([a-z_]+):/gm)].map((match) => match[1])).toEqual([
      "push",
      "workflow_dispatch"
    ]);
    expect(triggers).toMatch(/^ {4}branches: \[main\]\n/m);
  });

  // Only staging's own changes deploy staging.
  it("does not deploy staging when only the release changes", () => {
    expect(staging).toContain('- ".github/workflows/release-production.yml"');
    expect(staging).toContain('- ".eas/workflows/release-production.yml"');
  });
});

describe("the production release (GitHub)", () => {
  it("runs for a release tag only, one at a time", () => {
    expect(release).toMatch(/\non:\n {2}push:\n {4}tags: \["v\*\.\*\.\*"\]\n\n/);
    expect(release).not.toContain("workflow_dispatch");
    expect(release).toMatch(
      /\nconcurrency:\n {2}group: release-production\n {2}cancel-in-progress: false\n {2}queue: max\n/
    );
  });

  it("re-runs the CI and checks the tag before asking for an approval", () => {
    expect(Object.keys(releaseJob)).toEqual([
      "checks",
      "verify-tag",
      "config",
      "export-web",
      "release",
      "fdroid-recipe",
      "fdroid-recipe-check",
      "fdroid-build",
      "fdroid-sign",
      "fdroid-verify",
      "fdroid-publish"
    ]);
    expect(releaseJob.checks).toContain("uses: ./.github/workflows/ci.yml");
    expect(releaseJob["verify-tag"]).toContain("Tag must match package.json version");
    expect(releaseJob["verify-tag"]).toContain("git merge-base --is-ancestor HEAD origin/main");
    expect(releaseJob["verify-tag"]).not.toContain("if:");
    expect(releaseJob.config).toContain("needs: [checks, verify-tag]");
    // The token only where a reviewer approved (environment production).
    expect(code(release).match(/secrets\.EXPO_TOKEN/g)).toHaveLength(2);
    for (const id of ["config", "release"]) {
      expect(releaseJob[id]).toContain("environment: production");
    }
  });

  // Each approved release shows in its environment's deployments, on the repository's page.
  it("records a deployment in each environment it uses", () => {
    expect(
      Object.fromEntries(
        Object.entries(releaseJob)
          .map(([id, job]) => [id, environmentOf(job)] as const)
          .filter(([, environment]) => environment !== null)
      )
    ).toEqual({
      config: { name: "production", deployment: true },
      release: { name: "production", deployment: true },
      "fdroid-sign": { name: "fdroid", deployment: true }
    });
    expect(code(release).match(/^ +environment:/gm)).toHaveLength(3);
    expect(code(release)).not.toContain("deployment:");
  });

  it("exports the web app without any token, and deploys that export to production", () => {
    expectWebDeploy(releaseJob, {
      environment: { name: "production", deployment: true },
      easEnvironment: "production",
      variant: "production",
      artifact: "web-production",
      exportNeeds: "config",
      deployJob: "release",
      deployCommand: "eas deploy --prod"
    });
  });

  // The web app that serves the passkeys' files goes first, then the app's build and submission.
  it("starts the app's release on EAS once the web app is deployed", () => {
    const deploy = releaseJob.release.indexOf("eas deploy --prod");
    const start = releaseJob.release.indexOf(
      "eas workflow:run .eas/workflows/release-production.yml --non-interactive --no-wait"
    );
    expect(deploy).toBeGreaterThanOrEqual(0);
    expect(start).toBeGreaterThan(deploy);
    expect(releaseJob.release).toContain('-F "commit=$(git rev-parse HEAD)"');
  });
});

describe("the EAS builds", () => {
  // The Android release builds compile the C++ of every native module for four ABIs. Each Gradle
  // worker runs one task at a time, and a C++ task's ninja runs compilers on every CPU of EAS's
  // medium worker (4 CPUs, 16 GB), beside Gradle's JVM, whose heap R8 fills, and Kotlin's daemon.
  // With more than one worker, the compilers of several modules run at once and the worker can run
  // out of memory: Gradle is killed ("Gradle build daemon disappeared unexpectedly"). With one
  // worker, Gradle runs one task at a time, whatever their order.
  // GRADLE_OPTS set here replaces the worker's (docs.expo.dev/build-reference/infrastructure),
  // whose values for the medium worker it repeats, the number of workers apart.
  it("builds Android with one Gradle worker, on the medium worker's settings", () => {
    expect(eas.build.base.android?.env?.GRADLE_OPTS).toBe(
      '"-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g -XX:+HeapDumpOnOutOfMemoryError ' +
        '-Dfile.encoding=UTF-8" -Dorg.gradle.parallel=true -Dorg.gradle.daemon=false ' +
        "-Dorg.gradle.workers.max=1"
    );
    for (const profile of ["staging", "production"]) {
      const build = eas.build[profile];
      expect(build).toMatchObject({ extends: "base" });
      // The medium worker, whose heap -Xmx4g is; GRADLE_OPTS kept from the base profile.
      expect(build.android?.resourceClass).toBeUndefined();
      expect(build.env?.GRADLE_OPTS).toBeUndefined();
      expect(build.android?.env?.GRADLE_OPTS).toBeUndefined();
    }
    expect(eas.build.base.ios).toBeUndefined();
  });

  // R8 renames the native code of the stores' Android builds (app.config.ts): its mapping.txt,
  // which turns a native stack back into the code's names, is kept with every Android build. Only
  // in Android's section: an iOS build has no such file.
  it("keeps R8's mapping with every Android build", () => {
    expect(eas.build.base.android?.buildArtifactPaths).toEqual([
      "android/app/build/outputs/mapping/release/mapping.txt"
    ]);
    expect(eas.build.base.buildArtifactPaths).toBeUndefined();
    for (const profile of ["staging", "production"]) {
      const build = eas.build[profile];
      expect(build).toMatchObject({ extends: "base" });
      expect(build.buildArtifactPaths).toBeUndefined();
      expect(build.android?.buildArtifactPaths).toBeUndefined();
    }
  });
});

describe("the EAS workflows", () => {
  it("never deploy a web app: the GitHub workflows deploy what they exported without a token", () => {
    for (const workflow of [easStaging, easRelease]) {
      expect(code(workflow)).not.toMatch(/type: deploy\b|\beas deploy\b/);
    }
  });

  // Started by the GitHub release only: never on a push nor a pull request.
  it("release the app only when the GitHub release starts it, one release at a time", () => {
    expect(easRelease).toMatch(/\non:\n {2}workflow_dispatch:\n/);
    expect(easRelease).not.toMatch(/\n {2}(push|pull_request\w*|schedule):/);
    expect(easRelease).toMatch(/\nconcurrency:\n {2}group: release-production\n {2}queue: max\n/);
    expect(easStaging).not.toMatch(/\n {2}(push|pull_request\w*|schedule):/);
  });

  // The production web app serves the passkeys' association files on their RP ID's host: they are
  // checked where Apple and Android read them before each app goes to its store. Android and iOS
  // alike, neither waiting for the other.
  it("builds each app, then checks the passkey files and submits it", () => {
    expect(Object.keys(easReleaseJob)).toEqual([
      "build_android",
      "submit_android",
      "build_ios",
      "submit_ios",
      "release_android",
      "release_ios"
    ]);
    for (const platform of PLATFORMS) {
      const build = easReleaseJob[`build_${platform}`];
      const submit = easReleaseJob[`submit_${platform}`];
      expect(build).toContain("type: build");
      expect(build).not.toContain("needs:");
      expect(build).toMatch(
        new RegExp(`params:\n {6}platform: ${platform}\n {6}profile: production\n`)
      );
      expect(build).toContain("EXPO_PUBLIC_GIT_COMMIT: ${{ inputs.commit }}");
      expect(submit).toContain(`needs: [build_${platform}]`);
      expect(submit).toContain("type: submit");
      expect(submit).toContain(`build_id: \${{ needs.build_${platform}.outputs.build_id }}`);
      expect(submit).toMatch(/\n {6}profile: production\n/);
      expect(submit).toContain("APP_VARIANT: production");
      expect(submit).toMatch(
        /before_submit:\n[\s\S]*run: node scripts\/passkey-association\.js --check\n/
      );
    }
  });

  // What the submissions do: neither reaches the stores' public by itself. Android goes to the
  // internal track, iOS to App Store Connect (TestFlight); each release job takes it from there.
  it("submit each app where its release job takes it from", () => {
    expect(eas.submit.production.android).toEqual({
      track: "internal",
      releaseStatus: "completed"
    });
    // The production app of the App Store, the v2's: the one the web app's install links name.
    const appStoreId = /\/id(\d+)$/.exec(IOS_APP_URL)?.[1];
    expect(appStoreId).toMatch(/^\d+$/);
    expect(eas.submit.production.ios).toEqual({ ascAppId: appStoreId });
  });

  // Staging: for each platform, an update when a build has the platform's fingerprint, a build
  // otherwise, signed with the credentials a hook writes (staging-*-credentials.js).
  it("deploy staging to each platform on its own", () => {
    expect(Object.keys(easStagingJob)).toEqual([
      "fingerprint",
      "get_build_android",
      "build_android",
      "update_android",
      "get_build_ios",
      "build_ios",
      "update_ios"
    ]);
    expect(easStagingJob.fingerprint).toContain("environment: preview");
    expect(easStagingJob.fingerprint).toContain("APP_VARIANT: staging");
    for (const platform of PLATFORMS) {
      const getBuild = easStagingJob[`get_build_${platform}`];
      const build = easStagingJob[`build_${platform}`];
      const update = easStagingJob[`update_${platform}`];
      expect(getBuild).toContain("needs: [fingerprint]");
      expect(getBuild).toMatch(
        new RegExp(`params:\n {6}platform: ${platform}\n {6}profile: staging\n`)
      );
      expect(getBuild).toContain(
        `runtime_version: \${{ needs.fingerprint.outputs.${platform}_fingerprint_hash }}`
      );
      expect(getBuild).toContain("wait_for_in_progress: true");

      expect(build).toContain(`needs: [get_build_${platform}]`);
      expect(build).toContain(`if: \${{ !needs.get_build_${platform}.outputs.build_id }}`);
      expect(build).toMatch(
        new RegExp(`params:\n {6}platform: ${platform}\n {6}profile: staging\n`)
      );
      expect(build).toContain("EXPO_PUBLIC_GIT_COMMIT: ${{ inputs.commit }}");

      expect(update).toContain(`needs: [get_build_${platform}]`);
      expect(update).toContain(`if: \${{ needs.get_build_${platform}.outputs.build_id }}`);
      expect(update).toContain("environment: preview");
      expect(update).toContain("APP_VARIANT: staging");
      expect(update).toMatch(new RegExp(`\n {6}branch: staging\n {6}platform: ${platform}\n`));
    }
    // The refresh needs credentials managed by EAS (Expo, "Internal distribution"): the staging
    // iOS app's are local (staging-ios-credentials.js), its profile made again by hand.
    expect(easStaging).not.toContain("refresh_ad_hoc_provisioning_profile");
  });

  // Each version goes to its store's review once built and submitted, with its notes
  // (scripts/store-release.js), on the build's own version and build number. The job holds the
  // stores' keys: it runs the script alone, with Node's built-in modules, never a package.
  it("send each app for review once submitted, running no package next to the stores' keys", () => {
    const stores = { android: "google-play", ios: "app-store" };
    for (const platform of PLATFORMS) {
      const job = easReleaseJob[`release_${platform}`];
      expect(job).toContain(`needs: [build_${platform}, submit_${platform}]`);
      expect(job).toContain("environment: production");
      expect(job).not.toMatch(/\btype:/);
      expect(job).toContain(`RELEASE_VERSION: \${{ needs.build_${platform}.outputs.app_version }}`);
      expect(job).toContain(
        `RELEASE_BUILD_NUMBER: \${{ needs.build_${platform}.outputs.app_build_version }}`
      );
      const runs = [...job.matchAll(/^\s*(?:- )?(run|uses): (.*)$/gm)].map((line) => line[2]);
      expect(runs).toEqual([
        "eas/checkout",
        `node scripts/store-release.js ${stores[platform]} "$RELEASE_VERSION" "$RELEASE_BUILD_NUMBER"`
      ]);
      expect(job).not.toMatch(RUNS_PACKAGES);
      expect(job).not.toContain("install_node_modules");
    }

    // The script and the scripts it loads require Node's built-in modules, or one another.
    const loaded = new Set<string>();
    const load = (file: string) => {
      if (loaded.has(file)) return;
      loaded.add(file);
      for (const [, name] of read(`scripts/${file}`).matchAll(/require\("([^"]+)"\)/g)) {
        if (name.startsWith("node:")) continue;
        expect(name).toMatch(/^\.\/[a-z-]+$/);
        load(`${name.slice(2)}.js`);
      }
    };
    load("store-release.js");
    expect([...loaded].sort()).toEqual(["release-notes.js", "store-notes.js", "store-release.js"]);
  });

  // The submit jobs get the release jobs' EAS environment (production), where EAS Submit runs
  // fastlane (pilot for iOS, supply for Android): a variable that fastlane reads as one of its
  // options fails the submission. APP_STORE_CONNECT_API_KEY, a file's path there, is read by pilot
  // as its `api_key` option, a Hash, and fails submit_ios: no variable of this environment has a
  // name that fastlane reads. The names below are fastlane's (2.240.1 and 2.242.0): its exact
  // names, then the prefixes of its tools' and actions' own. APP_STORE_CONNECT_API_KEY_ID is not
  // one of them (fastlane's is APP_STORE_CONNECT_API_KEY_KEY_ID): names are compared whole.
  it("keep fastlane's names out of the production environment, which the submit jobs get too", () => {
    const FASTLANE_NAMES = [
      "APP_STORE_CONNECT_API_KEY",
      "APP_STORE_CONNECT_API_KEY_PATH",
      "APP_STORE_CONNECT_API_KEY_KEY_ID",
      "APP_STORE_CONNECT_API_KEY_ISSUER_ID",
      "APP_STORE_CONNECT_API_KEY_KEY",
      "APP_STORE_CONNECT_API_KEY_KEY_FILEPATH",
      "APP_STORE_CONNECT_API_KEY_IS_KEY_CONTENT_BASE64",
      "APP_STORE_CONNECT_API_KEY_DURATION",
      "APP_STORE_CONNECT_API_KEY_IN_HOUSE",
      "APP_STORE_CONNECT_API_KEY_SET_SPACESHIP_TOKEN",
      "DEMO_ACCOUNT_REQUIRED",
      "ACK_BUNDLE_INSTALLATION_WARNING"
    ];
    const FASTLANE_PREFIXES = ["PILOT_", "SUPPLY_", "DELIVER_", "FASTLANE_", "SPACESHIP_", "FL_"];
    const readByFastlane = (name: string) =>
      FASTLANE_NAMES.includes(name) || FASTLANE_PREFIXES.some((prefix) => name.startsWith(prefix));
    const sorted = (names: string[]) => [...new Set(names)].sort();

    // The table of the release jobs' comment: "  #   NAME  description".
    const documented = [...easRelease.matchAll(/^ {2}# {3}([A-Z][A-Z0-9_]*) {2,}\S/gm)].map(
      (line) => line[1]
    );
    // What the script reads: `environment.NAME`, and the key files' `readKeyFile("NAME", …)`, the
    // only read by a computed name.
    const storeRelease = read("scripts/store-release.js");
    const scriptReads = [
      ...storeRelease.matchAll(/\benvironment\.([A-Z][A-Z0-9_]*)\b/g),
      ...storeRelease.matchAll(/\breadKeyFile\("([A-Z][A-Z0-9_]*)"/g)
    ].map((match) => match[1]);
    expect(storeRelease.match(/\benvironment\[/g)).toEqual(["environment["]);
    expect(storeRelease.match(/\bprocess\.env\b/g)).toEqual(["process.env"]);

    const expected = [
      "ANTHROPIC_API_KEY",
      "APP_STORE_CONNECT_API_ISSUER_ID",
      "APP_STORE_CONNECT_API_KEY_ID",
      "APP_STORE_CONNECT_API_PRIVATE_KEY",
      "GOOGLE_PLAY_SERVICE_ACCOUNT_KEY",
      "STORE_NOTES_MODEL"
    ];
    expect(sorted(documented)).toEqual(expected);
    expect(sorted(scriptReads)).toEqual(expected);
    expect(expected.filter(readByFastlane)).toEqual([]);
    // The rule catches the name that failed submit_ios.
    expect(readByFastlane("APP_STORE_CONNECT_API_KEY")).toBe(true);
  });

  // fastlane supply, which submits the Android build, uploads every store listing it finds in
  // fastlane/metadata/android/ or metadata/ (its default `metadata_path`). The repository's is
  // F-Droid's (fastlane-changelogs.test.ts), which Google Play must not get: the submission takes
  // both folders away first, after the passkey check, and uploads the build alone.
  it("submit the Android build without F-Droid's store listing", () => {
    expect(fs.existsSync("fastlane/metadata/android")).toBe(true);
    expect(easReleaseJob.submit_android).toMatch(
      /run: node scripts\/passkey-association\.js --check\n {8}- name: Leave Google Play's store listing as it is\n {10}run: rm -rf fastlane\/metadata\/android metadata\n/
    );
    // Only the Android submission runs supply; iOS has no fastlane listing to upload.
    expect(easReleaseJob.submit_ios).not.toContain("fastlane");
    expect(fs.existsSync("fastlane/metadata/ios")).toBe(false);
  });

  // The stores' app is built, signed and submitted through EAS only; the F-Droid APKs only by the
  // release's F-Droid jobs, with the F-Droid key (the F-Droid release, below). No other file
  // builds, signs nor submits.
  it("leave no other way to build or submit the production app", () => {
    expect(fs.existsSync(".github/workflows/android-reproducible-build.yml")).toBe(false);
    expect(fs.existsSync(".eas/workflows/deploy-production-web.yml")).toBe(false);
    expect(code(release)).not.toMatch(/eas (build|submit)\b|ANDROID_UPLOAD_|jarsigner/);
  });
});

describe("the F-Droid release (GitHub)", () => {
  const FDROID_JOBS = [
    "fdroid-recipe",
    "fdroid-recipe-check",
    "fdroid-build",
    "fdroid-sign",
    "fdroid-verify",
    "fdroid-publish"
  ];
  /**
   * F-Droid's buildserver image, by its tag, as fdroiddata's CI takes it: F-Droid publishes it again
   * under that tag and drops the image before, which a digest would name in vain.
   * The digest of the image used goes to the job's log.
   */
  const IMAGE = "IMAGE: registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie\n";
  const LOGGED_DIGEST =
    'echo "F-Droid\'s buildserver image: $(docker image inspect --format \'{{index .RepoDigests 0}}\' "$IMAGE")"';

  it("builds, signs, verifies, then publishes, each after the one before", () => {
    expect(releaseJob["fdroid-recipe"]).toContain("needs: config\n");
    expect(releaseJob["fdroid-build"]).toContain("needs: fdroid-recipe\n");
    expect(releaseJob["fdroid-sign"]).toContain("needs: fdroid-build\n");
    expect(releaseJob["fdroid-verify"]).toContain("needs: [fdroid-build, fdroid-sign]\n");
    expect(releaseJob["fdroid-publish"]).toContain("needs: [fdroid-recipe, fdroid-verify]\n");
    // The stores' release waits for none of them.
    expect(releaseJob.release).toContain("needs: export-web\n");
  });

  // The recipe's values are config's public outputs; the APKs are built without any secret.
  it("builds the recipe in F-Droid's image, its digest logged, without any secret", () => {
    for (const id of ["fdroid-recipe", "fdroid-recipe-check", "fdroid-build", "fdroid-verify"]) {
      expect({ id, secret: HOLDS_A_SECRET.test(releaseJob[id]) }).toEqual({ id, secret: false });
      expect(releaseJob[id]).not.toContain("environment:");
    }
    // The recipe alone, which the builds build, and the whole file for fdroiddata beside it.
    expect(releaseJob["fdroid-recipe"]).toContain(
      '          node scripts/fdroid-recipe.js "$RUNNER_TEMP/fdroid"\n' +
        '          node scripts/fdroid-recipe.js "$RUNNER_TEMP/fdroid/fdroiddata" \\\n' +
        '            "$RUNNER_TEMP/fdroiddata-current.yml"\n'
    );
    // It refuses an F-Droid certificate the passkeys' association file does not list.
    expect(releaseJob["fdroid-recipe"]).toContain(
      "PASSKEY_ANDROID_CERT_SHA256: ${{ needs.config.outputs.PASSKEY_ANDROID_CERT_SHA256 }}"
    );
    expect(releaseJob["fdroid-build"]).toContain(
      "version-code: ${{ fromJSON(needs.fdroid-recipe.outputs.version-codes) }}"
    );
    expect(releaseJob["fdroid-verify"]).toContain("/source/scripts/fdroid-verify-apk.sh /signed");
    // The build job builds in the image through scripts/fdroid-ci-build.sh, which pulls it, logs
    // its digest, then runs it: the image whose digest the log tells.
    expect(releaseJob["fdroid-build"]).toContain(IMAGE);
    expect(releaseJob["fdroid-build"]).toContain("scripts/fdroid-ci-build.sh ");
    const ciBuild = read("scripts/fdroid-ci-build.sh");
    const pull = ciBuild.indexOf('docker pull --quiet "$IMAGE"');
    const logged = ciBuild.indexOf('echo "F-Droid\'s buildserver image: $digest"');
    const run = ciBuild.indexOf(
      '"$IMAGE" \\\n  /source/scripts/fdroid-build-apk.sh /recipe "$VERSION_CODE"'
    );
    expect(pull !== -1 && pull < logged && logged < run).toBe(true);
    const verify = releaseJob["fdroid-verify"];
    expect(verify.includes(IMAGE)).toBe(true);
    const verifyPull = verify.indexOf('docker pull --quiet "$IMAGE"');
    expect(
      verifyPull !== -1 &&
        verifyPull < verify.indexOf(LOGGED_DIGEST) &&
        verify.indexOf(LOGGED_DIGEST) < verify.indexOf('"$IMAGE" \\\n')
    ).toBe(true);
    expect(code(release).match(/registry\.gitlab\.com\/fdroid\/fdroidserver\S*/g)).toEqual([
      "registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie",
      "registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie"
    ]);
  });

  it("builds the recipe at its own commit", () => {
    const calls = [...code(release).matchAll(/scripts\/fdroid-ci-build\.sh (.*)$/gm)].map(
      (match) => match[1]
    );
    expect(calls).toEqual(['"$RUNNER_TEMP/fdroid" "$VERSION_CODE" "$RUNNER_TEMP/unsigned"']);
    // On Docker's default network, as F-Droid's own build has it.
    expect(code(release)).not.toContain("DOCKER_NETWORK");
  });

  // Nothing of the build machine in an APK it publishes (plugins/reproducible-build): each unsigned
  // APK checked before fdroid-publish, which needs this job, as the CI's rehearsal checks them.
  it("checks each APK's fixed values before it publishes them", () => {
    const verify = releaseJob["fdroid-verify"];
    const step = stepsOf(verify).find((item) =>
      item.startsWith("name: Check each APK's fixed values\n")
    );
    expect(step).toContain('for apk in "$RUNNER_TEMP"/unsigned/*.apk; do\n');
    expect(step).toContain('unzip -p "$apk" resources.arsc > "$dir/resources.arsc" || true\n');
    expect(step).toContain('unzip -p "$apk" assets/app.manifest > "$dir/app.manifest" || true\n');
    expect(step).toContain('node scripts/fdroid-apk-fixed-values.js "$dir/resources.arsc" \\\n');
    expect(step?.endsWith('\n          exit "$status"')).toBe(true);
    // .nvmrc's Node, no cache, before the check.
    const node = verify.indexOf("uses: actions/setup-node@");
    expect(node).toBeGreaterThan(-1);
    expect(node).toBeLessThan(verify.indexOf("name: Check each APK's fixed values"));
    expect(verify).toContain("          node-version-file: .nvmrc\n");
    expect(releaseJob["fdroid-publish"]).toContain("needs: [fdroid-recipe, fdroid-verify]\n");
  });

  // Inside the pipeline, an APK is named by its versionCode (scripts/fdroid-ci-build.sh, the
  // artifacts, the checks); on the release, by the name its build's `binary` reads in the recipe,
  // which scripts/fdroid-recipe.js hands on (apk-names): no versionCode nor ABI written here.
  it("attaches each APK under the name its build's binary reads", () => {
    expect(read("scripts/fdroid-ci-build.sh")).toContain(
      'APK="ch.swissbitcoinpay.checkout_$VERSION_CODE.apk"'
    );
    expect(releaseJob["fdroid-recipe"]).toContain(
      "    outputs:\n" +
        "      version-codes: ${{ steps.recipe.outputs.version-codes }}\n" +
        "      apk-names: ${{ steps.recipe.outputs.apk-names }}\n"
    );
    const publish = releaseJob["fdroid-publish"];
    expect(publish).toContain("APK_NAMES: ${{ needs.fdroid-recipe.outputs.apk-names }}\n");
    expect(publish).toContain(
      'name="$(jq -er --arg code "${code##*_}" \'.[$code]\' <<< "$APK_NAMES")"\n'
    );
    expect(publish).toContain('cp "$apk" "$RUNNER_TEMP/release/$name"\n');
    expect([...publish.matchAll(/gh release upload (.*)$/gm)].map((match) => match[1])).toEqual([
      '"$GITHUB_REF_NAME" "$RUNNER_TEMP/release/$name"'
    ]);
    // Still never replaced: the same bytes are left, others fail the job.
    expect(publish).toContain(
      'if ! cmp -s "$RUNNER_TEMP/release/$name" "$RUNNER_TEMP/attached/$name"; then\n'
    );
    expect(publish).not.toMatch(/--clobber|gh release delete/);
    expect(code(release)).not.toMatch(/armeabi|arm64|x86|_%c\b|3000\d{4}/);
    expect(FDROID_JOBS.every((id) => id in releaseJob)).toBe(true);
  });

  // The release's description is the version's English notes (release-notes/README.md), the file
  // the app shows in "What's new": written when the job creates the release, or when it finds one
  // with an empty description; one already written stays.
  it("describes the release with the version's English notes", () => {
    const publish = releaseJob["fdroid-publish"];
    expect(publish).toContain('notes="release-notes/${GITHUB_REF_NAME#v}/en.md"\n');
    expect(publish).toContain(
      'gh release create "$GITHUB_REF_NAME" --verify-tag --title "$GITHUB_REF_NAME" \\\n' +
        '              --notes-file "$notes"\n'
    );
    expect(publish).toContain(
      '            body="$(gh release view "$GITHUB_REF_NAME" --json body --jq \'.body\')"\n' +
        '            if [ -z "$(tr -d \'[:space:]\' <<< "$body")" ]; then\n' +
        '              gh release edit "$GITHUB_REF_NAME" --notes-file "$notes"\n'
    );
    expect(publish.match(/gh release (create|edit) /g)).toEqual([
      "gh release create ",
      "gh release edit "
    ]);
    expect(code(release)).not.toContain("The F-Droid APKs of");
    expect(code(release)).not.toMatch(/--notes "|--notes '|--generate-notes/);

    // Missing or empty notes fail the job before the release is created, changed or given an APK.
    const check = publish.indexOf(
      '          if [ ! -s "$notes" ]; then\n' +
        '            echo "::error::$notes is missing or empty."\n' +
        "            exit 1\n"
    );
    expect(check).toBeGreaterThan(publish.indexOf('notes="release-notes/'));
    for (const command of ["gh release create", "gh release edit", "gh release upload"]) {
      expect({ command, after: publish.indexOf(command) > check }).toEqual({
        command,
        after: true
      });
    }
    // So do APKs that are not the recipe's builds.
    expect(publish.indexOf('jq length <<< "$APK_NAMES"')).toBeGreaterThan(check);
    expect(publish.indexOf('cp "$apk" "$RUNNER_TEMP/release/$name"')).toBeLessThan(
      publish.indexOf("gh release create")
    );

    // The path the next release tag will read: package.json's version's notes.
    const { version } = JSON.parse(read("package.json")) as { version: string };
    const notes = `release-notes/${version}/en.md`;
    expect({ notes, exists: fs.existsSync(notes) }).toEqual({ notes, exists: true });
    expect(read(notes).trim()).not.toBe("");
  });

  // Its token writes the release: the job reads the notes from the tag's checkout, without the
  // token in it, and runs nothing of the repository.
  it("publishes with the token, running nothing of the repository", () => {
    const publish = releaseJob["fdroid-publish"];
    expect(publish).toMatch(/\n {4}permissions:\n {6}contents: write\n {4}steps:\n/);
    expect(publish).not.toMatch(RUNS_PACKAGES);
    expect(publish).not.toMatch(/scripts\/|\bnode\b|\bpython3?\b|\bbash\b|\bsource\b|(?:^|\s)\. /m);
    expect(publish).not.toContain("environment:");
    expect(publish).not.toMatch(/\bsecrets\./);
    expect([...publish.matchAll(/uses: (\S+)/g)].map((match) => match[1].split("@")[0])).toEqual([
      "actions/checkout",
      "actions/download-artifact"
    ]);
    const [checkout] = stepsOf(publish);
    expect(checkout).toMatch(
      /^uses: actions\/checkout@\S+ # \S+\n {8}with:\n {10}persist-credentials: false$/
    );
  });
});

// A pull request that changes the F-Droid build rehearses the release's F-Droid jobs (ci.yml,
// fdroid/README.md): its code runs there, with no secret but the read-only token that lists its
// files, in a job that runs nothing of the repository.
describe("the F-Droid rehearsal (CI)", () => {
  const ci = read(".github/workflows/ci.yml");
  const ciJob = jobsOf(ci);
  const REHEARSAL = [
    "fdroid-rehearsal-recipe",
    "fdroid-rehearsal-npm",
    "fdroid-rehearsal-build",
    "fdroid-rehearsal-check"
  ];

  it("runs on a pull request from this repository that changes the F-Droid build only", () => {
    const scope = ciJob["fdroid-scope"];
    expect(scope).toContain("if: github.event_name == 'pull_request'\n");
    expect(scope).toContain('if [ "$HEAD_REPOSITORY" = "$GITHUB_REPOSITORY" ]; then');
    expect(scope).toContain('if grep -qE "$FDROID_BUILD_PATHS" <<< "$files"; then');
    // What the F-Droid build is made of; nothing else of the app.
    const paths = new RegExp(
      /\n {10}FDROID_BUILD_PATHS: >-\n {12}(\S+)\n/.exec(scope)?.[1] ?? "$^"
    );
    for (const file of [
      "fdroid/metadata/ch.swissbitcoinpay.checkout.yml",
      "scripts/fdroid-build-apk.sh",
      "plugins/fdroid/app.plugin.ts",
      "plugins/google-stubs/app.plugin.ts",
      "modules/card-socket/android/build.gradle",
      "app.config.ts",
      "package.json",
      "package-lock.json",
      ".nvmrc",
      ".npmrc",
      ".github/workflows/ci.yml",
      ".github/workflows/release-production.yml"
    ]) {
      expect({ file, rehearsed: paths.test(file) }).toEqual({ file, rehearsed: true });
    }
    for (const file of [
      "src/app/(app)/pos/charge.tsx",
      "README.md",
      "scripts/release-notes.js",
      ".github/workflows/deploy-staging.yml",
      "src/__tests__/package.json.test.ts"
    ]) {
      expect({ file, rehearsed: paths.test(file) }).toEqual({ file, rehearsed: false });
    }
    for (const id of REHEARSAL) {
      expect({ id, pullRequest: /\bgithub\.event_name == 'pull_request'/.test(ciJob[id]) }).toEqual(
        {
          id,
          pullRequest: true
        }
      );
    }
    expect(ciJob["fdroid-rehearsal-recipe"]).toContain("needs: fdroid-scope\n");
    expect(ciJob["fdroid-rehearsal-npm"]).toContain("needs: fdroid-scope\n");
    // Not among the checks main's protection requires.
    expect(ciJob.result).toContain("needs: [checks, tests]\n");
  });

  it("holds no secret, but the scope's read-only token, where nothing of the repository runs", () => {
    const scope = ciJob["fdroid-scope"];
    expect(scope).toMatch(/\n {4}permissions:\n {6}pull-requests: read\n {4}outputs:\n/);
    expect(scope).not.toMatch(/actions\/checkout|scripts\/[\w-]+\.(?:sh|js)|: write\b/);
    expect(scope).not.toMatch(RUNS_PACKAGES);
    for (const id of REHEARSAL) {
      expect({ id, secret: HOLDS_A_SECRET.test(ciJob[id]) }).toEqual({ id, secret: false });
      expect(ciJob[id]).not.toContain("environment:");
      expect(ciJob[id]).not.toContain("permissions:");
    }
  });

  // As the release builds them (same script, image and disk), twice each, at the pull request's
  // commit, which F-Droid's build fetches from this repository; then compared and checked.
  // One job per APK, which builds it twice in a row, each build in a container of its own, and
  // fails unless both give the same bytes.
  it("builds each APK twice as the release builds it, then compares and checks them", () => {
    const build = ciJob["fdroid-rehearsal-build"];
    expect(build).toContain("    name: F-Droid APK ${{ matrix.version-code }}\n");
    expect(build).toMatch(
      /\n {6}matrix:\n {8}version-code: \$\{\{ fromJSON\(needs\.fdroid-rehearsal-recipe\.outputs\.version-codes\) \}\}\n {4}steps:\n/
    );
    expect(build).toContain("COMMIT: ${{ github.event.pull_request.head.sha }}\n");
    expect(build).toContain("IMAGE: registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie\n");
    expect(build).toContain(
      "          for build in first second; do\n" +
        '            network=""\n' +
        '            if [ "$build" = second ]; then network=fdroid-second-build; fi\n' +
        '            DOCKER_NETWORK="$network" scripts/fdroid-ci-build.sh "$RUNNER_TEMP/recipes/build" \\\n' +
        '              "$VERSION_CODE" "$RUNNER_TEMP/$build" "$COMMIT"\n'
    );
    expect(build).toContain(
      'if ! cmp -s "$RUNNER_TEMP/first/$apk" "$RUNNER_TEMP/second/$apk"; then'
    );
    expect(build).toMatch(
      /\n {8}with:\n {10}name: fdroid-rehearsal-\$\{\{ matrix\.version-code \}\}\n {10}path: \$\{\{ runner\.temp \}\}\/first\/\n/
    );
    // The second build on a network of its own, whose subnet is not Docker's default one
    // (172.17.0.0/16), where the first build and the release's run: an APK that holds its machine's
    // address differs (plugins/reproducible-build).
    const network = /\n {10}docker network create --subnet (\S+) fdroid-second-build\n/.exec(build);
    expect(network?.[1]).toMatch(/^\d+\.\d+\.\d+\.\d+\/\d+$/);
    expect(network?.[1]).not.toMatch(/^172\.17\./);
    expect(build.indexOf("docker network create")).toBeLessThan(build.indexOf("for build in"));
    const ciBuild = read("scripts/fdroid-ci-build.sh");
    expect(ciBuild).toContain('NETWORK="${DOCKER_NETWORK:-}"\n');
    expect(ciBuild).toContain('if ! docker run --rm ${NETWORK:+--network "$NETWORK"} \\\n');
    expect(ciBuild.match(/docker run /g)).toHaveLength(1);
    // Each build's addresses in its log, and in its annotation.
    expect(read("scripts/fdroid-build-apk.sh")).toContain(
      'echo "IPv4 addresses of the build: ${addresses:-unknown}"\n'
    );
    expect(ciBuild).toContain('|^IPv4 addresses of the build:\' "$LOG"');
    const freeDisk = (job: string) =>
      stepsOf(job).find((step) => step.startsWith("name: Free the runner's disk"));
    expect(freeDisk(build)).toBeDefined();
    expect(freeDisk(build)).toBe(freeDisk(releaseJob["fdroid-build"]));
    const check = ciJob["fdroid-rehearsal-check"];
    expect(check).toContain("needs: [fdroid-rehearsal-recipe, fdroid-rehearsal-build]\n");
    expect(check).toContain(
      'apk="$RUNNER_TEMP/apks/fdroid-rehearsal-$code/ch.swissbitcoinpay.checkout_$code.apk"'
    );
    // The Breez library built from its sources has the npm package's interface.
    expect(check).toContain(
      'echo "$expected  $RUNNER_TEMP/android-artifacts.zip" | sha256sum -c -'
    );
    expect(check).toContain("node scripts/fdroid-breez-interface.js \\\n");
    expect(check).toContain("debian:trixie-slim /source/scripts/fdroid-check-apk.sh /apks /recipe");
    // Each APK's fixed values, checked as the release checks its own.
    const fixed = (job: string) =>
      stepsOf(job).find((step) => step.startsWith("name: Check each APK's fixed values\n"));
    expect(fixed(check)).toContain('for apk in "$RUNNER_TEMP"/built/*.apk; do\n');
    expect(fixed(check)).toContain("        if: ${{ !cancelled() }}\n");
    expect(fixed(check)?.replace("        if: ${{ !cancelled() }}\n", "")).toBe(
      fixed(releaseJob["fdroid-verify"])?.replace("/unsigned/*.apk", "/built/*.apk")
    );
  });

  it("checks the recipe with fdroiddata's jobs, and npm's install with every npm", () => {
    const recipe = ciJob["fdroid-rehearsal-recipe"];
    expect(recipe).toContain("debian:trixie-slim /source/scripts/fdroid-check-recipe.sh");
    // Three sets of values, each alone and as the whole file for fdroiddata.
    expect(recipe.match(/^ {10}write [\w-]+ /gm)).toHaveLength(3);
    expect(recipe).toContain('node scripts/fdroid-recipe.js "$dir/fdroiddata" ');
    const npm = ciJob["fdroid-rehearsal-npm"];
    expect(npm.match(/npm ci --no-audit --no-fund\n/g)).toHaveLength(2);
    // An exact npm 12, which the weekly dependency update moves (scripts/update-deps.js).
    const npm12 = /npm install --global --no-audit --no-fund npm@(12\.\d+\.\d+)\n/.exec(npm)?.[1];
    expect(npm12).toBeDefined();
    expect(npm).toContain(`[ "$(npm --version)" = ${npm12} ]\n`);
    expect(npm).toContain("debian:trixie-slim \\\n            /source/scripts/fdroid-npm-forky.sh");
    expect(npm.match(/git diff --exit-code package-lock\.json\n/g)).toHaveLength(3);
    expect(npm.match(/scripts\/fdroid-npm-manifest\.sh \. > /g)).toHaveLength(3);
    expect(npm).toContain("for other in npm12 forky; do");
  });
});

// The F-Droid scripts work at the commits of fdroidserver, of the buildserver's git configuration
// and of fdroiddata that one file names: the build, the signatures' check and fdroiddata's checks
// run the same code.
describe("the F-Droid scripts", () => {
  const pins = read("scripts/fdroid-pins.sh");

  it("take their pinned commits from one file", () => {
    for (const name of ["FDROIDSERVER_COMMIT", "BOOTSTRAP_COMMIT", "FDROIDDATA_COMMIT"]) {
      expect(pins).toMatch(new RegExp(`^${name}="[0-9a-f]{40}"$`, "m"));
    }
    // fdroidserver's master from e9dcaa11 on: the lint rule on subshells, the scanner's classes.
    expect(pins).toContain('FDROIDSERVER_COMMIT="e9dcaa11bccec6c0376563055756f7d96eb45ce5"');
    const scripts = fs
      .readdirSync("scripts")
      .filter((file) => /^fdroid-.*\.sh$/.test(file) && file !== "fdroid-pins.sh");
    const cloning = scripts.filter((file) =>
      read(`scripts/${file}`).includes("gitlab.com/fdroid/")
    );
    expect(cloning.sort()).toEqual([
      "fdroid-build-apk.sh",
      "fdroid-check-apk.sh",
      "fdroid-check-recipe.sh",
      "fdroid-verify-apk.sh"
    ]);
    for (const file of cloning) {
      const text = read(`scripts/${file}`);
      expect({ file, sourced: text.includes('source "$(dirname "$0")/fdroid-pins.sh"') }).toEqual({
        file,
        sourced: true
      });
      expect({ file, own: /_COMMIT="/.test(text) }).toEqual({ file, own: false });
    }
  });
});
