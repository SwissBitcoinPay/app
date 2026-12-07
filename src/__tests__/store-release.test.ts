import appConfig from "../../app.config";
import { withEnv } from "../../jest/env";
import {
  FakeAppStoreConnect,
  FakeClaude,
  FakeGooglePlay,
  claudeMessage,
  type FakeFetch,
  type PlayRelease
} from "../../jest/store-apis";
import packageJson from "../../package.json";

// Node's modules, typed here: the app's TypeScript has no Node types.
type KeyObject = { export(options: { type: "pkcs8"; format: "pem" }): string };
const crypto = jest.requireActual<{
  generateKeyPairSync(
    type: "rsa" | "ec",
    options: { modulusLength: number } | { namedCurve: string }
  ): { privateKey: KeyObject; publicKey: KeyObject };
}>("crypto");
const fs = jest.requireActual<{
  writeFileSync(path: string, text: string): void;
  mkdirSync(path: string): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");

type Env = {
  fetch: FakeFetch;
  sleep(ms: number): Promise<void>;
  now(): number;
  log(line: string): void;
  googleKey?: unknown;
  appleKey?: unknown;
  claude?: { apiKey: string; model: string };
};
type Outcome = "submitted" | "unchanged";

// scripts/store-release.js: a version released on each store, sent for review.
const script = jest.requireActual<{
  BUILD_PROCESSING_TIMEOUT_MS: number;
  CLAUDE_API: string;
  PACKAGE_NAME: string;
  appStoreAppId(): string;
  checkRelease(version: string, buildNumber: string, packageVersion: string): void;
  draftStoreNotes(
    env: Env,
    release: { store: string; version: string; releaseNotes: Record<string, string> }
  ): Promise<Record<string, string>>;
  main(
    args: string[],
    environment: Record<string, string>,
    fetchImpl: FakeFetch,
    notesDir?: string
  ): Promise<Outcome>;
  readAppleKey(text: string, keyId: string, issuerId: string): unknown;
  readGoogleKey(text: string): unknown;
  releaseOnGooglePlay(
    env: Env,
    release: { version: string; versionCode: string; notes: Record<string, string> }
  ): Promise<Outcome>;
  releaseOnAppStore(
    env: Env,
    release: { version: string; buildNumber: string; notes: Record<string, string>; appId: string }
  ): Promise<Outcome>;
}>("../../scripts/store-release.js");

const NOTES = {
  fr: "Nouveau\n• Une chose.",
  en: "New\n• A thing.",
  de: "Neu\n• Eine Sache.",
  it: "Novità\n• Una cosa.",
  es: "Novedades\n• Una cosa.",
  pt: "Novidades\n• Uma coisa.",
  fi: "Uutta\n• Asia."
};

/** A version's release notes, which Claude writes the stores' notes from. */
const RELEASE_NOTES = {
  fr: "### Nouveau\n\n- Une chose.",
  en: "### New\n\n- A thing.",
  de: "### Neu\n\n- Eine Sache.",
  it: "### Novità\n\n- Una cosa.",
  es: "### Novedades\n\n- Una cosa.",
  pt: "### Novidades\n\n- Uma coisa.",
  fi: "### Uutta\n\n- Asia."
};

const ANTHROPIC_API_KEY = "sk-ant-api03-test";
const CLAUDE = { apiKey: ANTHROPIC_API_KEY, model: "test-model" };

const SERVICE_ACCOUNT = "release@sattle-example.iam.gserviceaccount.com";
const KEY_ID = "ABCDE12345";
const ISSUER_ID = "57246542-96fe-1a63-e053-0824d011072a";
const APP_ID = "6444370155";

const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const GOOGLE_KEY_JSON = JSON.stringify({
  type: "service_account",
  client_email: SERVICE_ACCOUNT,
  private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" })
});
const APPLE_KEY_PEM = ec.privateKey.export({ type: "pkcs8", format: "pem" });

/** The script's environment over a fake store: a clock that waits advance, and its log. */
function environment(fetch: FakeFetch) {
  let clock = Date.UTC(2026, 11, 3, 12);
  const lines: string[] = [];
  const env: Env = {
    fetch,
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    log: (line) => lines.push(line),
    googleKey: script.readGoogleKey(GOOGLE_KEY_JSON),
    appleKey: script.readAppleKey(APPLE_KEY_PEM, KEY_ID, ISSUER_ID),
    claude: CLAUDE
  };
  return { env, lines, elapsed: () => clock - Date.UTC(2026, 11, 3, 12) };
}

describe("the Google Play release", () => {
  const release = { version: "3.0.1", versionCode: "3000001", notes: NOTES };
  let play: FakeGooglePlay;

  beforeEach(() => {
    play = new FakeGooglePlay(script.PACKAGE_NAME, SERVICE_ACCOUNT, rsa.publicKey as never);
    play.bundles = [3000000, 3000001];
    play.listings = ["en-US", "fr-FR", "de-DE", "pt-BR", "ja-JP"];
    play.production = [{ versionCodes: ["3000000"], status: "completed" }];
  });

  it("is the production track's release for every user, with its notes, sent for review", async () => {
    const { env, lines } = environment(play.fetch);

    await expect(script.releaseOnGooglePlay(env, release)).resolves.toBe("submitted");

    expect(play.production).toEqual<PlayRelease[]>([
      {
        versionCodes: ["3000001"],
        status: "completed",
        releaseNotes: [
          { language: "en-US", text: NOTES.en },
          { language: "fr-FR", text: NOTES.fr },
          { language: "de-DE", text: NOTES.de },
          { language: "pt-BR", text: NOTES.pt }
        ]
      }
    ]);
    // Sent for review, never cancelling changes already in review.
    expect(play.commits).toEqual([{ changesInReviewBehavior: "ERROR_IF_IN_REVIEW" }]);
    expect(play.edits.size).toBe(0);
    expect(lines.join("\n")).not.toMatch(/play-token|BEGIN|eyJ/);
  });

  it("promotes a staged rollout of the version to every user", async () => {
    play.production = [{ versionCodes: ["3000001"], status: "inProgress" }];
    await script.releaseOnGooglePlay(environment(play.fetch).env, release);
    expect(play.production).toMatchObject([{ versionCodes: ["3000001"], status: "completed" }]);
  });

  it("changes nothing when the version already is production's release", async () => {
    await script.releaseOnGooglePlay(environment(play.fetch).env, release);
    play.inReview = false;
    play.requests.length = 0;

    await expect(script.releaseOnGooglePlay(environment(play.fetch).env, release)).resolves.toBe(
      "unchanged"
    );
    expect(play.commits).toHaveLength(1);
    expect(play.requests.filter((request) => /PUT|commit/.test(request))).toEqual([]);
    expect(play.edits.size).toBe(0);
  });

  it.each([
    [
      "a version code never uploaded",
      () => (play.bundles = [3000000]),
      "no app bundle of versionCode 3000001"
    ],
    [
      "a newer version in production",
      () => (play.production = [{ versionCodes: ["3000002"], status: "completed" }]),
      "production already has versionCode 3000002, newer than 3000001"
    ],
    [
      "a release halted in the Play Console",
      () => (play.production = [{ versionCodes: ["3000001"], status: "halted" }]),
      "was halted in the Play Console"
    ],
    [
      "changes already in review, which it never cancels",
      () => (play.inReview = true),
      "HTTP 400, Changes are currently in review."
    ],
    [
      "a store listing in none of the notes' languages",
      () => (play.listings = ["ja-JP"]),
      "no language of the store listing has release notes"
    ]
  ])("is refused for %s, the edit deleted", async (_, arrange, message) => {
    arrange();
    const before = structuredClone(play.production);

    await expect(script.releaseOnGooglePlay(environment(play.fetch).env, release)).rejects.toThrow(
      message
    );

    expect(play.production).toEqual(before);
    expect(play.commits).toEqual([]);
    expect(play.edits.size).toBe(0);
  });

  it("is tried again after a failure of a request that creates nothing", async () => {
    play.failNext("GET", /\/bundles$/, 503);
    play.failNext("GET", /\/listings$/, null);
    play.failNext("PUT", /\/tracks\/production$/, 429);
    const { env, elapsed } = environment(play.fetch);

    await expect(script.releaseOnGooglePlay(env, release)).resolves.toBe("submitted");
    expect(elapsed()).toBeGreaterThan(0);
  });

  it("is never tried again after a failure of a request that creates something", async () => {
    play.failNext("POST", /:commit$/, 503);

    await expect(script.releaseOnGooglePlay(environment(play.fetch).env, release)).rejects.toThrow(
      "HTTP 503"
    );
    expect(play.requests.filter((request) => request.endsWith(":commit"))).toHaveLength(1);
    expect(play.commits).toEqual([]);

    // Run again, it releases the version.
    await expect(script.releaseOnGooglePlay(environment(play.fetch).env, release)).resolves.toBe(
      "submitted"
    );
  });

  it("is refused to a key that Google does not know", async () => {
    const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const { env } = environment(play.fetch);
    env.googleKey = script.readGoogleKey(
      JSON.stringify({
        type: "service_account",
        client_email: SERVICE_ACCOUNT,
        private_key: other.privateKey.export({ type: "pkcs8", format: "pem" })
      })
    );

    await expect(script.releaseOnGooglePlay(env, release)).rejects.toThrow(
      "POST /token: HTTP 400, invalid_grant: Invalid JWT Signature."
    );
    expect(play.requests.filter((request) => request.includes("androidpublisher"))).toEqual([]);
  });
});

describe("the App Store release", () => {
  const release = { version: "3.0.1", buildNumber: "3000001", notes: NOTES, appId: APP_ID };
  let asc: FakeAppStoreConnect;

  beforeEach(() => {
    asc = new FakeAppStoreConnect(APP_ID, KEY_ID, ISSUER_ID, ec.publicKey as never);
    asc.locales = ["en-US", "fr-FR", "de-DE", "it", "es-ES", "pt-PT", "fi"];
    asc.builds = [
      {
        id: "build-1",
        version: "3000001",
        preReleaseVersion: "3.0.1",
        processingState: "PROCESSING",
        readsUntilValid: 3
      }
    ];
    asc.versions = [
      {
        id: "version-0",
        versionString: "3.0.0",
        state: "READY_FOR_DISTRIBUTION",
        releaseType: "MANUAL",
        buildId: "build-0",
        localizations: []
      }
    ];
  });

  it("waits for Apple's processing, prepares the version and submits it for review", async () => {
    const { env, elapsed } = environment(asc.fetch);

    await expect(script.releaseOnAppStore(env, release)).resolves.toBe("submitted");

    expect(elapsed()).toBeGreaterThan(0);
    const version = asc.versions.find((item) => item.versionString === "3.0.1")!;
    expect(version).toMatchObject({
      state: "WAITING_FOR_REVIEW",
      // Released as soon as App Review approves it.
      releaseType: "AFTER_APPROVAL",
      buildId: "build-1"
    });
    expect(
      Object.fromEntries(version.localizations.map((item) => [item.locale, item.whatsNew]))
    ).toEqual({
      "en-US": NOTES.en,
      "fr-FR": NOTES.fr,
      "de-DE": NOTES.de,
      it: NOTES.it,
      "es-ES": NOTES.es,
      "pt-PT": NOTES.pt,
      fi: NOTES.fi
    });
    expect(asc.submissions).toEqual([
      {
        id: expect.any(String),
        state: "WAITING_FOR_REVIEW",
        items: [{ id: expect.any(String), versionId: version.id, state: "READY_FOR_REVIEW" }]
      }
    ]);
  });

  it("changes nothing once the version was sent for review", async () => {
    await script.releaseOnAppStore(environment(asc.fetch).env, release);
    asc.requests.length = 0;

    await expect(script.releaseOnAppStore(environment(asc.fetch).env, release)).resolves.toBe(
      "unchanged"
    );
    expect(asc.requests.filter((request) => !request.startsWith("GET"))).toEqual([]);
  });

  it("prepares a version made by hand, without its phased release", async () => {
    asc.builds[0].processingState = "VALID";
    asc.versions.push({
      id: "version-hand",
      versionString: "3.0.1",
      state: "PREPARE_FOR_SUBMISSION",
      releaseType: "MANUAL",
      buildId: null,
      localizations: [{ id: "loc-fr", locale: "fr-FR", whatsNew: "Ancien texte" }],
      phasedRelease: { id: "phased-1", state: "INACTIVE" }
    });

    await script.releaseOnAppStore(environment(asc.fetch).env, release);

    expect(asc.versions.find((item) => item.id === "version-hand")).toMatchObject({
      state: "WAITING_FOR_REVIEW",
      releaseType: "AFTER_APPROVAL",
      buildId: "build-1",
      localizations: [{ locale: "fr-FR", whatsNew: NOTES.fr }],
      phasedRelease: undefined
    });
  });

  it("goes on with the submission an interrupted run left being prepared", async () => {
    asc.builds[0].processingState = "VALID";
    asc.submissions = [{ id: "draft", state: "READY_FOR_REVIEW", items: [] }];

    await script.releaseOnAppStore(environment(asc.fetch).env, release);

    expect(asc.submissions).toMatchObject([{ id: "draft", state: "WAITING_FOR_REVIEW" }]);
    expect(asc.requests.filter((request) => request === "POST /v1/reviewSubmissions")).toEqual([]);
  });

  it("is refused before any change for a locale that has no notes", async () => {
    asc.locales = ["en-US", "ja"];

    await expect(script.releaseOnAppStore(environment(asc.fetch).env, release)).rejects.toThrow(
      "no notes for the locale(s) ja"
    );
    expect(asc.requests.filter((request) => request.startsWith("PATCH"))).toEqual([]);
    expect(asc.submissions).toEqual([]);
  });

  it.each([
    [
      "a build Apple refused",
      () => (asc.builds[0].processingState = "INVALID"),
      "Apple refused build 3000001 (INVALID)"
    ],
    [
      "a build never uploaded",
      () => (asc.builds = []),
      "build 3000001 still not processed (not listed yet) after 60 minutes"
    ],
    [
      "a version sent for review with another build",
      () => {
        asc.builds[0].processingState = "VALID";
        asc.versions.push({
          id: "version-other",
          versionString: "3.0.1",
          state: "WAITING_FOR_REVIEW",
          releaseType: "MANUAL",
          buildId: "build-other",
          localizations: []
        });
      },
      "version 3.0.1 was sent for review (WAITING_FOR_REVIEW) with another build"
    ],
    [
      "a version App Review rejected",
      () => {
        asc.builds[0].processingState = "VALID";
        asc.versions.push({
          id: "version-rejected",
          versionString: "3.0.1",
          state: "REJECTED",
          releaseType: "MANUAL",
          buildId: "build-1",
          localizations: []
        });
      },
      "version 3.0.1 is REJECTED; App Review's answer is in App Store Connect"
    ],
    [
      "a review submission with unresolved issues",
      () => {
        asc.builds[0].processingState = "VALID";
        asc.submissions = [{ id: "old", state: "UNRESOLVED_ISSUES", items: [] }];
      },
      "a review submission is UNRESOLVED_ISSUES"
    ],
    [
      "a review submission being prepared with other items",
      () => {
        asc.builds[0].processingState = "VALID";
        asc.submissions = [
          {
            id: "draft",
            state: "READY_FOR_REVIEW",
            items: [{ id: "event", versionId: "version-0", state: "READY_FOR_REVIEW" }]
          }
        ];
      },
      "the review submission being prepared holds other items"
    ]
  ])("is refused for %s, nothing submitted", async (_, arrange, message) => {
    arrange();

    await expect(script.releaseOnAppStore(environment(asc.fetch).env, release)).rejects.toThrow(
      message
    );
    expect(
      asc.requests.filter((request) => /^PATCH \/v1\/reviewSubmissions/.test(request))
    ).toEqual([]);
  });

  it("waits for Apple's processing as long as BUILD_PROCESSING_TIMEOUT_MS", async () => {
    asc.builds = [];
    const { env, elapsed } = environment(asc.fetch);

    await expect(script.releaseOnAppStore(env, release)).rejects.toThrow("still not processed");
    expect(elapsed()).toBeGreaterThanOrEqual(script.BUILD_PROCESSING_TIMEOUT_MS);
    expect(elapsed()).toBeLessThan(script.BUILD_PROCESSING_TIMEOUT_MS + 60_000);
  });

  it("is refused to a key that Apple does not know", async () => {
    const { env } = environment(asc.fetch);
    env.appleKey = script.readAppleKey(APPLE_KEY_PEM, "ZZZZZ99999", ISSUER_ID);

    await expect(script.releaseOnAppStore(env, release)).rejects.toThrow(
      "GET /v1/builds: HTTP 401, Authentication credentials are missing or invalid."
    );
  });
});

describe("the stores' notes Claude writes", () => {
  let claude: FakeClaude;
  const release = { store: "google-play", version: "3.0.1", releaseNotes: RELEASE_NOTES };

  beforeEach(() => {
    claude = new FakeClaude(ANTHROPIC_API_KEY);
  });

  it("are the checked texts of Claude's answer, written to the log", async () => {
    claude.answers = [claudeMessage(NOTES)];
    const { env, lines } = environment(claude.fetch);
    await expect(script.draftStoreNotes(env, release)).resolves.toEqual(NOTES);
    expect(claude.requests).toEqual(["POST /v1/messages"]);
    expect(claude.bodies[0].model).toBe("test-model");
    expect(claude.bodies[0].messages[0].content).toContain(RELEASE_NOTES.fi);
    expect(lines).toEqual([
      "What's new on Google Play, version 3.0.1:",
      ...Object.entries(NOTES).map(([language, text]) => `--- ${language}\n${text}`)
    ]);
    expect(lines.join("\n")).not.toContain(ANTHROPIC_API_KEY);
  });

  it("are asked again once, with the faults of a refused answer", async () => {
    claude.answers = [
      claudeMessage({ ...NOTES, fi: "Uutta\n• iPhone-sovellus." }),
      claudeMessage(NOTES)
    ];
    const { env, lines } = environment(claude.fetch);
    await expect(script.draftStoreNotes(env, release)).resolves.toEqual(NOTES);
    expect(claude.bodies).toHaveLength(2);
    expect(claude.bodies[0].messages[0].content).not.toContain("refused");
    expect(claude.bodies[1].messages[0].content).toContain(
      '- fi: names "iPhone", another platform\'s'
    );
    expect(lines[0]).toBe(
      "What's new, answer 1 refused: fi: names \"iPhone\", another platform's."
    );
  });

  it("stop the release when the second answer is refused too", async () => {
    claude.answers = [claudeMessage(NOTES, "refusal"), claudeMessage({ ...NOTES, de: "" })];
    const { env } = environment(claude.fetch);
    await expect(script.draftStoreNotes(env, release)).rejects.toThrow(
      "What's new on Google Play: no answer within its rules after 2 tries (de: empty)."
    );
    expect(claude.bodies[1].messages[0].content).toContain("- the request was declined");
  });

  it("are asked again after a failure that gave no answer", async () => {
    claude.answers = [claudeMessage(NOTES)];
    claude.failNext("POST", /^\/v1\/messages$/, 529);
    claude.failNext("POST", /^\/v1\/messages$/, null);
    claude.failNext("POST", /^\/v1\/messages$/, 429);
    const { env, elapsed } = environment(claude.fetch);
    await expect(script.draftStoreNotes(env, release)).resolves.toEqual(NOTES);
    expect(claude.requests).toHaveLength(4);
    expect(elapsed()).toBe(42_000);
  });

  it("are refused to a key Anthropic does not know, without writing the key", async () => {
    const { env } = environment(claude.fetch);
    env.claude = { apiKey: "sk-ant-api03-other", model: "test-model" };
    const draft = script.draftStoreNotes(env, release);
    await expect(draft).rejects.toThrow("POST /v1/messages: HTTP 401, invalid x-api-key");
    await expect(draft).rejects.not.toThrow("sk-ant");
    expect(claude.bodies).toEqual([]);
  });
});

describe("the store release's command line", () => {
  let dir: string;
  const fail: FakeFetch = () => {
    throw new Error("No request expected");
  };
  const claudeEnv = { ANTHROPIC_API_KEY, STORE_NOTES_MODEL: "test-model" };

  beforeEach(() => {
    dir = fs.mkdtempSync(join(tmpdir(), "store-release-"));
    fs.writeFileSync(join(dir, "play.json"), GOOGLE_KEY_JSON);
    fs.writeFileSync(join(dir, "asc.p8"), APPLE_KEY_PEM);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("is refused for a wrong store, version or build number, before any request", async () => {
    const env = { ...claudeEnv, GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: join(dir, "play.json") };
    const run = (args: string[]) => script.main(args, env, fail);
    await expect(run(["huawei", packageJson.version, "1"])).rejects.toThrow("Usage:");
    await expect(run(["google-play", packageJson.version])).rejects.toThrow("Usage:");
    await expect(run(["google-play", "v3.0.1", "1"])).rejects.toThrow('Version "v3.0.1"');
    await expect(run(["google-play", packageJson.version, "0"])).rejects.toThrow(
      'Build number "0"'
    );
    await expect(run(["google-play", packageJson.version, "3e6"])).rejects.toThrow(
      'Build number "3e6"'
    );
    await expect(run(["google-play", "99.0.0", "99000000"])).rejects.toThrow(
      `Version 99.0.0 is not package.json's (${packageJson.version}).`
    );
  });

  it("is refused for a version without release notes, before any request", async () => {
    fs.mkdirSync(join(dir, "notes"));
    await expect(
      script.main(
        ["google-play", packageJson.version, "3000001"],
        { ...claudeEnv, GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: join(dir, "play.json") },
        fail,
        join(dir, "notes")
      )
    ).rejects.toThrow(`release-notes/${packageJson.version}: missing.`);
  });

  it("is refused without Claude's key and model, before any request", async () => {
    const run = (env: Record<string, string>) =>
      script.main(
        ["google-play", packageJson.version, "3000001"],
        { GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: join(dir, "play.json"), ...env },
        fail
      );
    await expect(run({ STORE_NOTES_MODEL: "test-model" })).rejects.toThrow(
      "ANTHROPIC_API_KEY is not set."
    );
    await expect(
      run({ ANTHROPIC_API_KEY: "sk-ant key", STORE_NOTES_MODEL: "test-model" })
    ).rejects.toThrow("ANTHROPIC_API_KEY: not an API key.");
    await expect(run({ ANTHROPIC_API_KEY, STORE_NOTES_MODEL: " " })).rejects.toThrow(
      "STORE_NOTES_MODEL is not set."
    );
    await expect(run({ ANTHROPIC_API_KEY })).rejects.toThrow("STORE_NOTES_MODEL is not set.");
    await expect(run({ ANTHROPIC_API_KEY, STORE_NOTES_MODEL: "Test Model" })).rejects.toThrow(
      'STORE_NOTES_MODEL: "Test Model" is not a model id.'
    );
  });

  it("is refused without each store's key, or with a key of another kind", async () => {
    const run = (store: string, env: Record<string, string>) =>
      script.main([store, packageJson.version, "3000001"], { ...claudeEnv, ...env }, fail);
    await expect(run("google-play", {})).rejects.toThrow(
      "GOOGLE_PLAY_SERVICE_ACCOUNT_KEY is not set."
    );
    await expect(
      run("google-play", { GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: join(dir, "missing.json") })
    ).rejects.toThrow("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: its file cannot be read.");
    await expect(
      run("google-play", { GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: join(dir, "asc.p8") })
    ).rejects.toThrow("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: not a JSON key.");
    await expect(run("app-store", {})).rejects.toThrow(
      "APP_STORE_CONNECT_API_PRIVATE_KEY is not set."
    );
    // fastlane pilot reads APP_STORE_CONNECT_API_KEY as its own option (submit_ios fails on it):
    // the key's variable has another name, and that one is never read.
    await expect(
      run("app-store", {
        APP_STORE_CONNECT_API_KEY: join(dir, "asc.p8"),
        APP_STORE_CONNECT_API_KEY_ID: KEY_ID,
        APP_STORE_CONNECT_API_ISSUER_ID: ISSUER_ID
      })
    ).rejects.toThrow("APP_STORE_CONNECT_API_PRIVATE_KEY is not set.");
    const apple = {
      APP_STORE_CONNECT_API_PRIVATE_KEY: join(dir, "asc.p8"),
      APP_STORE_CONNECT_API_KEY_ID: KEY_ID,
      APP_STORE_CONNECT_API_ISSUER_ID: ISSUER_ID
    };
    await expect(
      run("app-store", { ...apple, APP_STORE_CONNECT_API_PRIVATE_KEY: join(dir, "missing.p8") })
    ).rejects.toThrow("APP_STORE_CONNECT_API_PRIVATE_KEY: its file cannot be read.");
    await expect(
      run("app-store", { ...apple, APP_STORE_CONNECT_API_PRIVATE_KEY: join(dir, "play.json") })
    ).rejects.toThrow("APP_STORE_CONNECT_API_PRIVATE_KEY: its private key cannot be read.");
    await expect(
      run("app-store", { ...apple, APP_STORE_CONNECT_API_KEY_ID: "key" })
    ).rejects.toThrow("APP_STORE_CONNECT_API_KEY_ID");
    await expect(
      run("app-store", { ...apple, APP_STORE_CONNECT_API_ISSUER_ID: "team" })
    ).rejects.toThrow("APP_STORE_CONNECT_API_ISSUER_ID");
    fs.writeFileSync(join(dir, "rsa.p8"), rsa.privateKey.export({ type: "pkcs8", format: "pem" }));
    await expect(
      run("app-store", { ...apple, APP_STORE_CONNECT_API_PRIVATE_KEY: join(dir, "rsa.p8") })
    ).rejects.toThrow("APP_STORE_CONNECT_API_PRIVATE_KEY: not an App Store Connect key (P-256).");
  });

  describe("on Google Play", () => {
    let play: FakeGooglePlay;
    let claude: FakeClaude;
    let log: jest.SpyInstance;
    const fetch: FakeFetch = (url, init) =>
      url.startsWith(script.CLAUDE_API) ? claude.fetch(url, init) : play.fetch(url, init);
    const run = () =>
      script.main(
        ["google-play", packageJson.version, "3000001"],
        { ...claudeEnv, GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: join(dir, "play.json") },
        fetch
      );

    beforeEach(() => {
      play = new FakeGooglePlay(script.PACKAGE_NAME, SERVICE_ACCOUNT, rsa.publicKey as never);
      play.bundles = [3000001];
      claude = new FakeClaude(ANTHROPIC_API_KEY);
      log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    });
    afterEach(() => log.mockRestore());

    it("releases the version with the notes Claude wrote from its release notes", async () => {
      claude.answers = [claudeMessage(NOTES)];
      await expect(run()).resolves.toBe("submitted");
      expect(claude.bodies[0].model).toBe("test-model");
      expect(claude.bodies[0].messages[0].content).toContain(
        `The release notes of version ${packageJson.version}`
      );
      expect(play.production).toMatchObject([
        {
          versionCodes: ["3000001"],
          status: "completed",
          releaseNotes: [{ language: "en-US", text: NOTES.en }]
        }
      ]);
      expect(log).toHaveBeenCalledWith(`--- en\n${NOTES.en}`);
    });

    it("sends nothing to the store without notes within its rules", async () => {
      const faulty = claudeMessage({ ...NOTES, en: "New\n• On the App Store too." });
      claude.answers = [faulty, faulty];
      await expect(run()).rejects.toThrow(
        "What's new on Google Play: no answer within its rules after 2 tries (en: names \"App Store\", another platform's)."
      );
      expect(play.requests).toEqual([]);
    });
  });

  it("releases on the App Store with the notes Claude wrote for it", async () => {
    const asc = new FakeAppStoreConnect(APP_ID, KEY_ID, ISSUER_ID, ec.publicKey as never);
    asc.locales = ["en-US", "fr-FR"];
    asc.builds = [
      {
        id: "build-1",
        version: "3000001",
        preReleaseVersion: packageJson.version,
        processingState: "VALID"
      }
    ];
    const claude = new FakeClaude(ANTHROPIC_API_KEY);
    claude.answers = [claudeMessage(NOTES)];
    const fetch: FakeFetch = (url, init) =>
      url.startsWith(script.CLAUDE_API) ? claude.fetch(url, init) : asc.fetch(url, init);
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      await expect(
        script.main(
          ["app-store", packageJson.version, "3000001"],
          {
            ANTHROPIC_API_KEY: `${ANTHROPIC_API_KEY}\n`,
            STORE_NOTES_MODEL: "test-model",
            APP_STORE_CONNECT_API_PRIVATE_KEY: join(dir, "asc.p8"),
            APP_STORE_CONNECT_API_KEY_ID: KEY_ID,
            APP_STORE_CONNECT_API_ISSUER_ID: ISSUER_ID
          },
          fetch
        )
      ).resolves.toBe("submitted");
      expect(log).toHaveBeenCalledWith(
        `What's new on the App Store, version ${packageJson.version}:`
      );
    } finally {
      log.mockRestore();
    }
    expect(claude.bodies[0].system).toContain("the iPhone and iPad app");
    const version = asc.versions.find((item) => item.versionString === packageJson.version)!;
    expect(version).toMatchObject({ state: "WAITING_FOR_REVIEW", buildId: "build-1" });
    expect(
      Object.fromEntries(version.localizations.map((item) => [item.locale, item.whatsNew]))
    ).toEqual({ "en-US": NOTES.en, "fr-FR": NOTES.fr });
  });

  it("releases the production app, on the App Store app EAS Submit uploads to", () => {
    const production = withEnv(
      { APP_VARIANT: "production", APP_DISTRIBUTION: undefined, EAS_BUILD: undefined },
      () => appConfig({ config: {} } as Parameters<typeof appConfig>[0])
    );
    expect(script.PACKAGE_NAME).toBe(production.android?.package);
    expect(script.appStoreAppId()).toBe(APP_ID);
  });

  it("checks a release's version and build number", () => {
    expect(() => script.checkRelease("3.0.1", "3000001", "3.0.1")).not.toThrow();
    expect(() => script.checkRelease("3.0.1", "-1", "3.0.1")).toThrow("Build number");
  });
});
