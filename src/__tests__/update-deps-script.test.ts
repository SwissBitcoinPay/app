// scripts/update-deps.js: the versions the weekly dependency update (scripts/update-deps.sh)
// installs. A version waits 7 days after its publication, 14 for a new major, but a security fix;
// never past the registry's `latest`, nor one the tree refuses as a peer, nor a deprecated one. The
// registry and GitHub are given as data: no test reaches the network.
import packageJson from "../../package.json";

declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(path: string): string[];
  existsSync(path: string): boolean;
  statSync(path: string): { mode: number };
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const semver = jest.requireActual<{ satisfies(version: string, range: string): boolean }>("semver");

const ROOT = join(__dirname, "..", "..");

type Cut = { minor: Date; major: Date };
type Entry = { version: string; kind: string | null; reason: string };
type Release = {
  tag_name: string;
  published_at: string;
  draft?: boolean;
  prerelease?: boolean;
  body?: string;
};
type LockEntry = { version: string; peerDependencies?: Record<string, string> };
/** npm's `deprecated` by version: any truthy value marks one deprecated. */
type Deprecated = Record<string, unknown>;
type TreeEntry = {
  name?: string;
  version: string;
  resolved?: string;
  link?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};
type Arrival = { name: string; version: string; notice: unknown };
type Replacement = {
  name: string;
  installed: string[];
  usedBy: string;
  supported: string | null;
  notices: unknown[];
};
type Planned = Map<
  string,
  { version: string; manifest: { peerDependencies?: Record<string, string> } }
>;

const script = jest.requireActual<{
  WAIT_DAYS: { minor: number; major: number };
  HELD: Record<string, string>;
  SAME_VERSION: string[][];
  FOLLOWERS: { leaders: string[]; followers: string[] }[];
  cutoffs(today: string): Cut;
  isMajorUpgrade(from: string, to: string): boolean;
  upgradeKind(from: string, to: string): string;
  pickVersion(input: {
    current: string;
    time: Record<string, string>;
    versions?: string[];
    latest?: string;
    cut: Cut;
    deprecated?: Deprecated;
    blockedBy?: (version: string) => string | null;
  }): { version: string; kind: string | null; notApplied: Entry[] };
  peerConflict(input: {
    name: string;
    version: string;
    peers?: Record<string, string>;
    tree: Record<string, LockEntry>;
    planned: Planned;
    satisfies(version: string, range: string): boolean;
    lifted?: Set<string>;
  }): string | null;
  liftedNames(overrides?: Record<string, unknown>): Set<string>;
  packageName(location: string): string;
  registryName(location: string, entry: { name?: string }): string;
  commonVersion(picks: string[][]): string | null;
  followedVersion(
    follower: string,
    leaderManifests: { dependencies?: Record<string, string> }[]
  ): string | null;
  pickActionTag(input: { current: string; releases: Release[]; cut: Cut }): {
    tag: string;
    kind: string | null;
    notApplied: Entry[];
  };
  pickNode(input: { current: string; releases: Release[]; cut: Cut }): {
    version: string;
    reason: string | null;
    notApplied: Entry[];
  };
  pickSecurityFix(input: {
    installed: string;
    vulnerableRanges: string[];
    time: Record<string, string>;
    versions?: string[];
    latest?: string;
    cut: Cut;
    deprecated?: Deprecated;
    satisfies(version: string, range: string): boolean;
  }): {
    fix: string | null;
    elsewhere: string | null;
    deprecatedFix?: { version: string; notice: unknown };
  };
  noticeText(deprecated: unknown): string;
  parseDeprecations(output: string): Deprecated;
  parseVersionView(
    output: string,
    version: string
  ): { time: Record<string, string>; deprecated: unknown; latest?: string };
  overrideKey(name: string, version: string, lines: string[]): string;
  semverLine(version: string): string;
  transitiveNames(input: {
    tree: Record<string, { name?: string; version: string; resolved?: string; link?: boolean }>;
    direct: Set<string>;
    times: Map<string, Record<string, string> | undefined>;
    cut: Cut;
  }): string[];
  notargetPackage(output: string): string | null;
  parseAudit(output: string): { vulnerabilities: Record<string, unknown> };
  scriptsToApprove(input: { wanted: string[]; base: string[]; approved: Set<string> }): string[];
  namesToHold(input: {
    before: Record<string, TreeEntry>;
    after: Record<string, TreeEntry>;
    recent: Set<string>;
    satisfies(version: string, range: string): boolean;
  }): string[];
  recentVersions(input: {
    base: Map<string, { name: string; version: string }>;
    lock: Map<string, { name: string; version: string }>;
    times: Map<string, Record<string, string>>;
    security: Map<string, Set<string>>;
    cut: Cut;
  }): { name: string; version: string; published: string | null }[];
  deprecatedArrivals(input: {
    before: Record<string, TreeEntry>;
    after: Record<string, TreeEntry>;
    deprecations: Map<string, unknown>;
    accepted?: Set<string>;
  }): { failing: Arrival[]; accepted: Arrival[]; unused: string[] };
  parseAccepted(text?: string): Set<string>;
  toReplaceList(input: {
    tree: Record<string, TreeEntry>;
    deprecations: Map<string, unknown>;
    latest: Map<string, string | undefined>;
  }): Replacement[];
  moveAction(text: string, repository: string, sha: string, tag: string): string;
  actionsOf(text: string): Map<string, { sha: string; tag: string }>;
  reportTables(input: {
    changes: { name: string; from?: string; to?: string; kind: string }[];
    notApplied: { name: string; version: string; reason: string }[];
    toReplace?: Replacement[];
  }): string;
}>("../../scripts/update-deps.js");

const TODAY = "2026-12-12";
const cut = script.cutoffs(TODAY);
const satisfies = (version: string, range: string) => semver.satisfies(version, range);

describe("the cutoffs", () => {
  it("count 7 days, and 14 for a new major, from the day's start in UTC", () => {
    expect(script.WAIT_DAYS).toEqual({ minor: 7, major: 14 });
    expect(cut.minor.toISOString()).toBe("2026-12-05T00:00:00.000Z");
    expect(cut.major.toISOString()).toBe("2026-11-28T00:00:00.000Z");
  });

  it("refuse anything but a day of the calendar", () => {
    // Date reads 2026-02-31 as March 3rd: refused, not moved.
    for (const day of ["", "2026-12-1", "12/12/2026", "2026-13-45", "2026-02-31", "2026-11-31"]) {
      expect(() => script.cutoffs(day)).toThrow();
    }
  });
});

describe("a new major", () => {
  it("is another major, or another minor of a 0.x package (semver's caret)", () => {
    expect(script.isMajorUpgrade("9.39.5", "10.0.0")).toBe(true);
    expect(script.isMajorUpgrade("0.28.4", "0.29.0")).toBe(true);
    expect(script.isMajorUpgrade("0.0.3", "0.0.4")).toBe(true);
    expect(script.isMajorUpgrade("0.28.4", "0.28.6")).toBe(false);
    expect(script.isMajorUpgrade("27.1.1", "27.2.11")).toBe(false);
    expect(script.upgradeKind("27.1.1", "27.2.11")).toBe("minor");
    expect(script.upgradeKind("3.10.1", "3.10.2")).toBe("patch");
    expect(script.upgradeKind("0.28.4", "0.29.0")).toBe("major");
  });
});

describe("the version of a package", () => {
  const time = {
    created: "2025-01-01T00:00:00.000Z",
    modified: "2026-12-11T00:00:00.000Z",
    "1.0.0": "2025-01-01T00:00:00.000Z",
    "1.1.0": "2026-11-20T00:00:00.000Z",
    "1.2.0": "2026-12-04T23:59:59.000Z",
    "1.2.1": "2026-12-05T00:00:00.000Z",
    "1.3.0-beta.1": "2026-11-01T00:00:00.000Z",
    "2.0.0": "2026-11-27T12:00:00.000Z",
    "3.0.0": "2026-12-01T00:00:00.000Z",
    "4.0.0": "2026-11-01T00:00:00.000Z"
  };

  it("has waited 7 days, 14 for a new major, and is never past `latest` nor a pre-release", () => {
    // 4.0.0 is out of `latest` (another tag's, as Expo's next SDK); 3.0.0 has waited 11 days only.
    const picked = script.pickVersion({ current: "1.0.0", time, latest: "3.0.0", cut });
    expect(picked).toMatchObject({ version: "2.0.0", kind: "major" });
    expect(picked.notApplied).toEqual([
      { version: "4.0.0", kind: "major", reason: "not npm's latest yet (latest is 3.0.0)" },
      { version: "3.0.0", kind: "major", reason: "published 2026-12-01, less than 14 days ago" }
    ]);
  });

  it("is one the registry still serves: never an unpublished one, which npm's time keeps", () => {
    const versions = ["1.0.0", "1.1.0", "1.2.0", "1.2.1", "3.0.0", "4.0.0"];
    const picked = script.pickVersion({ current: "1.0.0", time, versions, latest: "3.0.0", cut });
    // 2.0.0 was unpublished: 1.2.0 is the newest that waited.
    expect(picked).toMatchObject({ version: "1.2.0", kind: "minor" });
    expect(picked.notApplied.map((entry) => entry.version)).toEqual(["4.0.0", "3.0.0"]);
  });

  it("takes a minor published before the cutoff, by the second", () => {
    const minorOnly = Object.fromEntries(
      Object.entries(time).filter(([version]) => !/^[234]\./.test(version))
    );
    const picked = script.pickVersion({ current: "1.0.0", time: minorOnly, latest: "1.2.1", cut });
    expect(picked).toMatchObject({ version: "1.2.0", kind: "minor" });
    expect(picked.notApplied.map((entry) => entry.version)).toEqual(["1.2.1"]);
  });

  it("falls back to an older version when the tree refuses the newest, and says why", () => {
    const picked = script.pickVersion({
      current: "1.0.0",
      time,
      latest: "3.0.0",
      cut,
      blockedBy: (version) => (version === "2.0.0" ? "eslint-plugin-x accepts ^1 only" : null)
    });
    expect(picked.version).toBe("1.2.0");
    expect(picked.notApplied).toEqual(
      expect.arrayContaining([
        { version: "2.0.0", kind: "major", reason: "eslint-plugin-x accepts ^1 only" }
      ])
    );
  });

  it("stays when nothing has waited long enough, and never goes down", () => {
    const fresh = { "1.0.0": time["1.0.0"], "1.0.1": "2026-12-11T00:00:00.000Z" };
    expect(script.pickVersion({ current: "1.0.0", time: fresh, cut }).version).toBe("1.0.0");
    expect(script.pickVersion({ current: "4.0.0", time, latest: "4.0.0", cut }).version).toBe(
      "4.0.0"
    );
  });
});

describe("a deprecated version", () => {
  const time = {
    "1.0.0": "2025-01-01T00:00:00.000Z",
    "1.1.0": "2026-10-01T00:00:00.000Z",
    "1.2.0": "2026-11-01T00:00:00.000Z",
    "1.3.0": "2026-11-20T00:00:00.000Z",
    "1.4.0": "2026-12-10T00:00:00.000Z"
  };
  const pick = (current: string, deprecated: Deprecated) =>
    script.pickVersion({ current, time, latest: "1.4.0", cut, deprecated });

  it("is never installed: the newest that is not and has waited is, the deprecated one named", () => {
    const picked = pick("1.0.0", { "1.1.0": "Old", "1.3.0": "Broken: use 1.4.0" });
    expect(picked).toMatchObject({ version: "1.2.0", kind: "minor" });
    // 1.1.0, below the version installed, is not named.
    expect(picked.notApplied).toEqual([
      { version: "1.4.0", kind: "minor", reason: "published 2026-12-10, less than 7 days ago" },
      { version: "1.3.0", kind: "minor", reason: "deprecated: `Broken: use 1.4.0`" }
    ]);
  });

  it("too recent as well, is named once, for its deprecation", () => {
    const picked = pick("1.0.0", { "1.4.0": "Broken" });
    expect(picked.version).toBe("1.3.0");
    expect(picked.notApplied).toEqual([
      { version: "1.4.0", kind: "minor", reason: "deprecated: `Broken`" }
    ]);
  });

  it("is one whose `deprecated` is truthy: an empty one is none, another value gives no reason", () => {
    expect(pick("1.0.0", { "1.3.0": "" }).version).toBe("1.3.0");
    expect(pick("1.0.0", {}).version).toBe("1.3.0");
    const picked = pick("1.0.0", { "1.3.0": true });
    expect(picked.version).toBe("1.2.0");
    expect(picked.notApplied).toContainEqual({
      version: "1.3.0",
      kind: "minor",
      reason: "deprecated: `no reason given`"
    });
    expect(script.noticeText(true)).toBe("no reason given");
    expect(script.noticeText("\n\t ")).toBe("no reason given");
  });

  it("in place is never moved to another deprecated version, same notice or not", () => {
    const eol = "This line is no longer supported";
    const all = { "1.0.0": eol, "1.1.0": eol, "1.2.0": eol, "1.3.0": "Broken", "1.4.0": eol };
    const stays = pick("1.0.0", all);
    expect(stays).toMatchObject({ version: "1.0.0", kind: null });
    // The deprecated version in place is To replace's, not Not applied's.
    expect(stays.notApplied.map((entry) => entry.version)).toEqual(["1.4.0"]);
    // A version that is not deprecated and has waited is installed.
    expect(pick("1.0.0", { ...all, "1.2.0": "" }).version).toBe("1.2.0");
  });
});

describe("the tree's peers", () => {
  const tree: Record<string, LockEntry> = {
    "": { version: "1.0.0" },
    "node_modules/typescript": { version: "6.0.3" },
    "node_modules/@babel/core": { version: "7.29.17" },
    "node_modules/@typescript-eslint/parser": {
      version: "8.72.2",
      peerDependencies: { typescript: ">=4.8.4 <6.1.0" }
    },
    "node_modules/a/node_modules/@scope/b": { version: "1.0.0" }
  };

  it("refuse a version a package of the tree leaves out of its peer range", () => {
    expect(
      script.peerConflict({
        name: "typescript",
        version: "7.0.2",
        tree,
        planned: new Map(),
        satisfies
      })
    ).toBe("@typescript-eslint/parser 8.72.2 accepts typescript >=4.8.4 <6.1.0 only");
    expect(
      script.peerConflict({
        name: "typescript",
        version: "6.0.4",
        tree,
        planned: new Map(),
        satisfies
      })
    ).toBeNull();
  });

  it("refuse a version whose own peer the tree gives outside its range", () => {
    expect(
      script.peerConflict({
        name: "@babel/plugin-transform-modules-commonjs",
        version: "8.1.4",
        peers: { "@babel/core": "^8.0.0" },
        tree,
        planned: new Map(),
        satisfies
      })
    ).toBe("needs @babel/core ^8.0.0, the tree has 7.29.17");
  });

  it("read a package planned in the same update instead of the lockfile's", () => {
    const planned: Planned = new Map([
      [
        "@typescript-eslint/parser",
        { version: "9.0.0", manifest: { peerDependencies: { typescript: ">=6 <8" } } }
      ]
    ]);
    expect(
      script.peerConflict({ name: "typescript", version: "7.0.2", tree, planned, satisfies })
    ).toBeNull();
  });

  // An override `"name": "$name"` gives the whole tree the direct dependency's version: a range on
  // that package is no conflict, the version's own nor a dependent's (dependencies.test.ts).
  it("leave out a range on a package an override gives its direct version", () => {
    const lifted = script.liftedNames({ typescript: "$typescript" });
    expect(
      script.peerConflict({
        name: "typescript",
        version: "7.0.2",
        tree,
        planned: new Map(),
        satisfies,
        lifted
      })
    ).toBeNull();
    expect(
      script.peerConflict({
        name: "typescript",
        version: "7.0.2",
        tree,
        planned: new Map(),
        satisfies,
        lifted: script.liftedNames({ "@babel/core": "$@babel/core" })
      })
    ).toBe("@typescript-eslint/parser 8.72.2 accepts typescript >=4.8.4 <6.1.0 only");

    const peers = { "@babel/core": "^8.0.0" };
    const candidate = { name: "@babel/plugin-transform-modules-commonjs", version: "8.1.4", peers };
    expect(
      script.peerConflict({
        ...candidate,
        tree,
        planned: new Map(),
        satisfies,
        lifted: script.liftedNames({ "@babel/core": "$@babel/core" })
      })
    ).toBeNull();
    expect(script.peerConflict({ ...candidate, tree, planned: new Map(), satisfies, lifted })).toBe(
      "needs @babel/core ^8.0.0, the tree has 7.29.17"
    );
  });

  it("lift only the overrides that name the direct dependency's own version", () => {
    expect(
      script.liftedNames({
        eslint: "$eslint",
        glob: "14.0.6",
        jsdom: "$eslint",
        "@scope/a": "$@scope/a",
        b: { ".": "$b" }
      })
    ).toEqual(new Set(["eslint", "@scope/a"]));
    expect(script.liftedNames()).toEqual(new Set());
  });

  it("name a nested package by its own name", () => {
    expect(script.packageName("node_modules/a/node_modules/@scope/b")).toBe("@scope/b");
  });
});

describe("packages installed together", () => {
  it("take the newest version they all may take", () => {
    expect(
      script.commonVersion([
        ["0.29.0", "0.28.6", "0.28.4"],
        ["0.28.6", "0.28.4"]
      ])
    ).toBe("0.28.6");
    expect(script.commonVersion([["2.0.0"], ["1.0.0"]])).toBeNull();
  });

  it("follow the exact version their leaders depend on, only when the leaders agree", () => {
    const leader = (version: string) => ({ dependencies: { "@noble/curves": version } });
    expect(script.followedVersion("@noble/curves", [leader("2.5.0"), leader("2.5.0")])).toBe(
      "2.5.0"
    );
    expect(script.followedVersion("@noble/curves", [leader("2.5.0"), leader("2.4.0")])).toBeNull();
    expect(script.followedVersion("@noble/curves", [leader("^2.5.0")])).toBeNull();
    expect(script.followedVersion("@noble/curves", [{}])).toBeNull();
  });

  it("name direct dependencies of the app", () => {
    const direct = {
      ...(packageJson as { dependencies: Record<string, string> }).dependencies,
      ...(packageJson as { devDependencies: Record<string, string> }).devDependencies
    };
    const named = [
      ...Object.keys(script.HELD),
      ...script.SAME_VERSION.flat(),
      ...script.FOLLOWERS.flatMap((group) => [...group.leaders, ...group.followers])
    ];
    for (const name of named) expect([name, name in direct]).toEqual([name, true]);
  });
});

describe("a GitHub Action", () => {
  const releases: Release[] = [
    { tag_name: "v7.2.0", published_at: "2026-12-02T02:48:31Z" },
    { tag_name: "v7.3.0", published_at: "2026-12-10T00:00:00Z" },
    { tag_name: "v8.0.0", published_at: "2026-11-20T00:00:00Z", prerelease: true },
    { tag_name: "v9.0.0", published_at: "2026-11-01T00:00:00Z", draft: true },
    { tag_name: "v7", published_at: "2026-12-02T02:48:31Z" },
    { tag_name: "v6.5.0", published_at: "2026-07-14T02:51:23Z" }
  ];

  it("moves to its newest release that waited, of the same tag style, no draft nor pre-release", () => {
    const picked = script.pickActionTag({ current: "v7.1.0", releases, cut });
    expect(picked).toMatchObject({ tag: "v7.2.0", kind: "minor" });
    expect(picked.notApplied.map((entry) => entry.version)).toEqual(["v7.3.0"]);
    const unprefixed = [{ tag_name: "9.0.3", published_at: "2026-11-06T18:11:15Z" }];
    expect(script.pickActionTag({ current: "9.0.2", releases: unprefixed, cut }).tag).toBe("9.0.3");
    expect(script.pickActionTag({ current: "9.0.2", releases, cut }).tag).toBe("9.0.2");
  });

  it("is moved on every line that uses it, its path and comment kept", () => {
    const old = "949feb2413d6458794dcd2491c4babbbce0c15c1";
    const sha = "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce";
    const text = [
      `      - uses: actions/setup-node@${old} # v7.1.0`,
      `        uses: actions/cache/restore@${old} # v6.1.0`,
      `      - uses: actions/setup-node@${old} # v7.1.0`,
      "      - uses: eas/checkout"
    ].join("\n");
    expect(script.moveAction(text, "actions/setup-node", sha, "v7.2.0")).toBe(
      [
        `      - uses: actions/setup-node@${sha} # v7.2.0`,
        `        uses: actions/cache/restore@${old} # v6.1.0`,
        `      - uses: actions/setup-node@${sha} # v7.2.0`,
        "      - uses: eas/checkout"
      ].join("\n")
    );
    expect([...script.actionsOf(text).keys()]).toEqual(["actions/setup-node", "actions/cache"]);
  });

  // The update moves only what it can read: an action pinned by its commit, its tag beside it.
  it("of each workflow is pinned by commit with its tag, so that the update moves it", () => {
    const directory = join(ROOT, ".github", "workflows");
    let pinned = 0;
    for (const file of fs.readdirSync(directory)) {
      const text = fs.readFileSync(join(directory, file), "utf8");
      const uses = text.split("\n").filter((line) => /^\s*(?:-\s+)?uses:\s/.test(line));
      const local = uses.filter((line) => /uses:\s+\.\//.test(line));
      expect([file, script.actionsOf(text).size > 0 || uses.length === local.length]).toEqual([
        file,
        true
      ]);
      for (const line of uses.filter((use) => !local.includes(use))) {
        const moved = script.moveAction(
          line,
          line.replace(/^.*uses:\s+([\w.-]+\/[\w.-]+).*$/, "$1"),
          "0".repeat(40),
          "v0.0.0"
        );
        expect([file, line, moved !== line]).toEqual([file, line, true]);
        pinned++;
      }
    }
    expect(pinned).toBeGreaterThan(0);
  });
});

describe("Node.js", () => {
  const release = (tag: string, published: string, body = "") => ({
    tag_name: tag,
    published_at: published,
    body
  });
  const releases: Release[] = [
    release("v27.0.0-alpha.0.3.0", "2026-12-09T23:40:36Z"),
    // GitHub's release bodies of Node.js start with blank lines.
    release("v26.15.0", "2026-12-09T08:56:45Z", "\n\n\nThis is a security release.\n"),
    release("v24.24.0", "2026-12-09T08:56:39Z", "\n\n\nThis is a security release.\n\n### Notable"),
    release("v26.14.0", "2026-11-30T23:07:33Z"),
    release("v24.23.0", "2026-11-30T23:07:40Z"),
    release("v26.13.1", "2026-11-11T16:44:25Z"),
    release("v24.22.3", "2026-11-11T16:44:08Z")
  ];

  it("takes a security release of its major whatever its age, and names the next major", () => {
    const picked = script.pickNode({ current: "24.23.0", releases, cut });
    expect(picked).toMatchObject({ version: "24.24.0", reason: "security" });
    expect(picked.notApplied).toEqual([
      expect.objectContaining({ version: "26.13.1", kind: "major" })
    ]);
  });

  it("otherwise takes its major's newest release that waited 7 days", () => {
    const quiet = releases.map((entry) => ({ ...entry, body: "" }));
    const picked = script.pickNode({ current: "24.22.3", releases: quiet, cut });
    expect(picked).toMatchObject({ version: "24.23.0", reason: null });
    expect(picked.notApplied[0]).toMatchObject({ version: "24.24.0" });
  });
});

describe("a security fix", () => {
  const time = {
    "1.4.2": "2026-09-01T00:00:00.000Z",
    "1.4.3": "2026-10-01T00:00:00.000Z",
    "1.4.4": "2026-11-01T00:00:00.000Z",
    "1.4.5": "2026-12-10T00:00:00.000Z",
    "2.0.0": "2026-10-01T00:00:00.000Z"
  };
  const fix = (vulnerableRanges: string[]) =>
    script.pickSecurityFix({
      installed: "1.4.3",
      vulnerableRanges,
      time,
      latest: "2.0.0",
      cut,
      satisfies
    });

  it("takes its major's newest safe version that waited, else the fix itself", () => {
    expect(fix(["<1.4.4"])).toEqual({ fix: "1.4.4", elsewhere: null });
    // Only a release of 2 days fixes it: installed all the same, a security fix.
    expect(fix(["<1.4.5"])).toEqual({ fix: "1.4.5", elsewhere: null });
    expect(fix(["<1.4.5", ">=2.0.0"])).toEqual({ fix: "1.4.5", elsewhere: null });
    // Never an older version, though it is out of the range.
    expect(fix([">=1.4.3 <1.4.4"]).fix).toBe("1.4.4");
  });

  it("never takes a release that came after a recent fix and has not waited either", () => {
    // The fix (1.4.4) is 2 days old, 1.4.5 one hour: the fix, not the newest.
    const recent = {
      "1.4.3": "2026-10-01T00:00:00.000Z",
      "1.4.4": "2026-12-10T00:00:00.000Z",
      "1.4.5": "2026-12-11T23:00:00.000Z"
    };
    expect(
      script.pickSecurityFix({
        installed: "1.4.3",
        vulnerableRanges: ["<1.4.4"],
        time: recent,
        latest: "1.4.5",
        cut,
        satisfies
      })
    ).toEqual({ fix: "1.4.4", elsewhere: null });
  });

  it("never forces a new major on the dependents, and names its first fix", () => {
    const majors = { ...time, "2.0.1": "2026-10-02T00:00:00.000Z" };
    expect(
      script.pickSecurityFix({
        installed: "1.4.3",
        vulnerableRanges: ["<2.0.0"],
        time: majors,
        latest: "2.0.1",
        cut,
        satisfies
      })
    ).toEqual({ fix: null, elsewhere: "2.0.0" });
    expect(fix(["<3.0.0"])).toEqual({ fix: null, elsewhere: null });
  });

  it("overrides one major line only when the tree has copies of several", () => {
    expect(script.semverLine("3.1.5")).toBe("3");
    expect(script.semverLine("0.2.7")).toBe("0.2");
    expect(script.semverLine("0.0.3")).toBe("0.0.3");
    expect(script.overrideKey("node-forge", "1.4.4", ["1"])).toBe("node-forge");
    expect(script.overrideKey("minimatch", "3.1.6", ["3", "9", "3"])).toBe("minimatch@3");
  });
});

describe("a security fix of a deprecated package", () => {
  const time = {
    "1.4.3": "2026-09-01T00:00:00.000Z",
    "1.4.4": "2026-10-01T00:00:00.000Z",
    "1.4.5": "2026-12-11T00:00:00.000Z",
    "2.0.0": "2026-10-01T00:00:00.000Z",
    "2.0.1": "2026-11-01T00:00:00.000Z"
  };
  const fix = (deprecated: Deprecated) =>
    script.pickSecurityFix({
      installed: "1.4.3",
      vulnerableRanges: ["<1.4.4"],
      time,
      latest: "2.0.1",
      cut,
      deprecated,
      satisfies
    });

  it("skips a deprecated fix for the next one that is not, however recent", () => {
    expect(fix({ "1.4.4": "Broken release" })).toEqual({ fix: "1.4.5", elsewhere: null });
  });

  it("is none when its line's fixes are all deprecated and the version in place is not", () => {
    expect(fix({ "1.4.4": "Broken", "1.4.5": "Broken" })).toEqual({
      fix: null,
      elsewhere: "2.0.0",
      deprecatedFix: { version: "1.4.4", notice: "Broken" }
    });
    // Nor is a later major's fix a deprecated one.
    expect(fix({ "1.4.4": "Broken", "1.4.5": "Broken", "2.0.0": "Broken" }).elsewhere).toBe(
      "2.0.1"
    );
  });

  it("of a line at its end of life is installed under the very same notice only", () => {
    const eol =
      "Old versions of glob are not supported, and contain widely publicized security " +
      "vulnerabilities, which have been fixed in the current version. Please update.";
    const glob = {
      "10.4.5": "2024-07-19T19:25:37.000Z",
      "10.5.0": "2025-11-17T19:56:06.000Z",
      "11.1.0": "2025-11-17T19:56:52.000Z",
      "14.0.0": "2026-11-01T00:00:00.000Z"
    };
    const deprecated = { "10.4.5": eol, "10.5.0": eol, "11.1.0": eol };
    const pickGlob = (notices: Deprecated) =>
      script.pickSecurityFix({
        installed: "10.4.5",
        vulnerableRanges: [">=10.2.0 <10.5.0"],
        time: glob,
        latest: "14.0.0",
        cut,
        deprecated: notices,
        satisfies
      });
    expect(pickGlob(deprecated)).toEqual({ fix: "10.5.0", elsewhere: null });
    // Another notice: a release flagged as broken, not the line's end of life.
    expect(pickGlob({ ...deprecated, "10.5.0": "Broken release, use 10.5.1" })).toEqual({
      fix: null,
      elsewhere: "14.0.0",
      deprecatedFix: { version: "10.5.0", notice: "Broken release, use 10.5.1" }
    });
  });
});

describe("npm's deprecations", () => {
  it("are read from npm view's array, lone object or empty output", () => {
    const many = JSON.stringify([
      { name: "glob", version: "7.2.3", deprecated: "Old versions of glob are not supported" },
      { name: "glob", version: "8.0.0", deprecated: "" },
      { name: "glob", version: "14.0.0" }
    ]);
    expect(script.parseDeprecations(many)).toEqual({
      "7.2.3": "Old versions of glob are not supported"
    });
    const one = { name: "whatwg-encoding", version: "3.1.1", deprecated: "Use @exodus/bytes" };
    expect(script.parseDeprecations(JSON.stringify(one))).toEqual({ "3.1.1": "Use @exodus/bytes" });
    expect(script.parseDeprecations(JSON.stringify({ name: "ms", version: "2.1.3" }))).toEqual({});
    expect(script.parseDeprecations("\n")).toEqual({});
  });

  it('fail on anything else: a failed read is never "not deprecated"', () => {
    expect(() => script.parseDeprecations('{"error":{"code":"E404"}}')).toThrow(
      "npm view printed no version"
    );
    expect(() => script.parseDeprecations('"2.1.3"')).toThrow("npm view printed no version");
    expect(() => script.parseDeprecations("npm error code E404")).toThrow();
  });

  it("of one version come with its package's time and the latest tag", () => {
    const time = { "3.1.0": "2024-01-01T00:00:00.000Z", "3.1.1": "2024-02-01T00:00:00.000Z" };
    const output = JSON.stringify({
      name: "whatwg-encoding",
      version: "3.1.1",
      time,
      deprecated: "Use @exodus/bytes",
      "dist-tags.latest": "3.1.1"
    });
    expect(script.parseVersionView(output, "3.1.1")).toEqual({
      time,
      deprecated: "Use @exodus/bytes",
      latest: "3.1.1"
    });
    expect(() => script.parseVersionView("", "3.1.1")).toThrow();
    expect(() =>
      script.parseVersionView(JSON.stringify({ name: "a", version: "3.1.0" }), "3.1.1")
    ).toThrow();
  });
});

describe("the tree's packages", () => {
  const registry = (name: string) => `https://registry.npmjs.org/${name}/-/${name}.tgz`;
  const tree = {
    "": { version: "1.0.0" },
    "node_modules/expo": { version: "58.1.2", resolved: registry("expo") },
    "node_modules/@expo/cli": { version: "58.1.24", resolved: registry("cli") },
    "node_modules/glob": { version: "13.0.7", resolved: registry("glob") },
    "node_modules/jest/node_modules/glob": { version: "10.5.0", resolved: registry("glob") },
    "node_modules/ms": { version: "2.1.3", resolved: registry("ms") },
    // An alias: string-width 4.2.3, installed as string-width-cjs (another package on npm).
    "node_modules/string-width-cjs": {
      name: "string-width",
      version: "4.2.3",
      resolved: registry("string-width")
    },
    "node_modules/uniffi": { version: "0.1.0", resolved: "git+https://github.com/a/b.git#0123" },
    "node_modules/local": { version: "1.0.0", link: true }
  };
  const times = new Map<string, Record<string, string> | undefined>([
    ["@expo/cli", { "58.1.24": "2026-12-08T23:50:00.000Z" }],
    ["glob", { "13.0.7": "2026-11-01T00:00:00.000Z", "10.5.0": "2026-01-01T00:00:00.000Z" }],
    ["ms", { "2.1.3": "2021-01-01T00:00:00.000Z" }],
    ["string-width", { "4.2.3": "2021-08-11T00:00:00.000Z" }],
    ["string-width-cjs", { "1.0.0": "2023-01-01T00:00:00.000Z" }]
  ]);

  it("move within their ranges when every copy is older than the cutoff", () => {
    // @expo/cli came with expo 58.1.2, after the cutoff: npm's --before would find no version.
    // The alias is dated by the package it installs, and moved under the name it has in the tree.
    expect(script.transitiveNames({ tree, direct: new Set(["expo"]), times, cut })).toEqual([
      "glob",
      "ms",
      "string-width-cjs"
    ]);
    expect(script.registryName("node_modules/string-width-cjs", { name: "string-width" })).toBe(
      "string-width"
    );
    expect(script.registryName("node_modules/a/node_modules/ms", {})).toBe("ms");
  });

  it("stay as they are when they are, or need, a new major that has not waited", () => {
    const at = (name: string, version: string, dependencies?: Record<string, string>) => ({
      version,
      resolved: registry(name),
      dependencies
    });
    const before = {
      "": { version: "1.0.0" },
      "node_modules/xml2js": at("xml2js", "0.5.0", { sax: ">=0.6.0" }),
      "node_modules/sax": at("sax", "1.6.1"),
      "node_modules/flat-cache": at("flat-cache", "6.1.23", { cacheable: "^2.5.0" }),
      "node_modules/cacheable": at("cacheable", "2.5.0", { qified: "^0.10.0" }),
      "node_modules/qified": at("qified", "0.10.1"),
      "node_modules/ms": at("ms", "2.1.2")
    };
    const after = {
      ...before,
      // Moved too, but accepts the sax in place: it moves.
      "node_modules/xml2js": at("xml2js", "0.6.0", { sax: ">=0.6.0" }),
      "node_modules/sax": at("sax", "2.0.0"),
      "node_modules/flat-cache": at("flat-cache", "6.1.25", { cacheable: "^2.6.0" }),
      "node_modules/cacheable": at("cacheable", "2.6.0", { qified: "^0.13.2" }),
      "node_modules/qified": at("qified", "0.13.4"),
      "node_modules/ms": at("ms", "2.1.3")
    };
    const hold = (recent: string[]) =>
      script.namesToHold({ before, after, recent: new Set(recent), satisfies });
    expect(hold(["sax"])).toEqual(["sax"]);
    expect(hold(["qified"])).toEqual(["cacheable", "flat-cache", "qified"]);
    expect(hold([])).toEqual([]);
  });

  it("name the package npm found no version of before the cutoff", () => {
    const output =
      "npm error code ETARGET\nnpm error notarget No matching version found for " +
      "@expo/cli@~58.1.24 with a date before 05/12/2026 01:00:00.\n";
    expect(script.notargetPackage(output)).toBe("@expo/cli");
    expect(script.notargetPackage("No matching version found for ms@^2 with a date before")).toBe(
      "ms"
    );
    expect(script.notargetPackage("npm error code E404")).toBeNull();
  });
});

describe("npm audit's report", () => {
  it('is read only when npm made one: a failed audit is never "no advisory"', () => {
    const report = {
      auditReportVersion: 2,
      vulnerabilities: {},
      metadata: { vulnerabilities: {} }
    };
    expect(script.parseAudit(JSON.stringify(report)).vulnerabilities).toEqual({});
    const failed = { error: { code: "ENOTFOUND", summary: "request to registry failed" } };
    expect(() => script.parseAudit(JSON.stringify(failed))).toThrow("npm audit gave no report");
    expect(() => script.parseAudit("{}")).toThrow("npm audit gave no report");
    expect(() => script.parseAudit("")).toThrow("npm audit printed no report");
  });
});

describe("the install scripts", () => {
  it("are approved, new ones and new versions too, but the packages' <ref> left unapproved", () => {
    expect(
      script.scriptsToApprove({
        wanted: [
          "@scope/approved@1.1.0",
          "@scope/moved@6.2.0",
          "@scope/new@1.0.0",
          "approved@1.0.1",
          "kept@2.0.0",
          "left@6.0.0",
          "moved@3.1.0",
          "new@1.0.0"
        ],
        base: [
          "@scope/approved@1.0.0",
          "@scope/moved@6.0.0",
          "approved@1.0.0",
          "kept@2.0.0",
          "left@6.0.0",
          "moved@3.0.0"
        ],
        approved: new Set(["@scope/approved@1.0.0", "approved@1.0.0", "kept@2.0.0"])
      })
    ).toEqual([
      "@scope/approved@1.1.0",
      "@scope/new@1.0.0",
      "approved@1.0.1",
      "kept@2.0.0",
      "new@1.0.0"
    ]);
  });

  it("leave a version <ref> had unapproved so, beside an approved one of the same package", () => {
    expect(
      script.scriptsToApprove({
        wanted: ["both@1.0.0", "both@2.1.0"],
        base: ["both@1.0.0", "both@2.0.0"],
        approved: new Set(["both@2.0.0"])
      })
    ).toEqual(["both@2.1.0"]);
  });
});

describe("the lockfile after the update", () => {
  const times = new Map<string, Record<string, string>>([
    [
      "@react-native/jest-preset",
      { "0.88.1": "2026-11-20T00:00:00.000Z", "0.88.2": "2026-12-07T12:51:02.122Z" }
    ],
    ["css-what", { "6.2.2": "2026-01-01T00:00:00.000Z", "6.2.3": "2026-12-11T00:00:00.000Z" }],
    ["@expo/cli", { "58.1.24": "2026-12-08T23:50:00.000Z" }],
    ["ms", { "2.1.3": "2021-01-01T00:00:00.000Z" }],
    ["string-width", { "4.2.3": "2021-08-11T00:00:00.000Z", "4.2.4": "2026-12-10T00:00:00.000Z" }],
    // Another package on npm than the alias installs: no 4.2.x there.
    ["string-width-cjs", { "1.0.0": "2023-01-01T00:00:00.000Z" }]
  ]);
  const at = (name: string, version: string) => ({ name, version });
  const base = new Map([
    ["node_modules/@react-native/jest-preset", at("@react-native/jest-preset", "0.88.1")],
    ["node_modules/css-what", at("css-what", "6.2.2")],
    ["node_modules/@expo/cli", at("@expo/cli", "58.1.24")],
    ["node_modules/string-width-cjs", at("string-width", "4.2.3")]
  ]);
  const lock = new Map([
    ["node_modules/@react-native/jest-preset", at("@react-native/jest-preset", "0.88.2")],
    ["node_modules/css-what", at("css-what", "6.2.3")],
    ["node_modules/@expo/cli", at("@expo/cli", "58.1.24")],
    ["node_modules/ms", at("ms", "2.1.3")]
  ]);

  it("holds no version it brought that is too recent, but its security fixes", () => {
    const recent = script.recentVersions({
      base,
      lock,
      times,
      security: new Map([["css-what", new Set(["6.2.3"])]]),
      cut
    });
    // A recent version the lockfile already had (@expo/cli) is not the update's.
    expect(recent).toEqual([
      {
        name: "@react-native/jest-preset",
        version: "0.88.2",
        published: "2026-12-07T12:51:02.122Z"
      }
    ]);
  });

  it("holds no new major that has not waited 14 days, transitive ones included", () => {
    const published = { name: "sax", published: "2026-11-30T00:00:00.000Z" };
    const recent = (version: string, from: string[]) =>
      script.recentVersions({
        base: new Map(from.map((v, i) => [`node_modules/${i}/node_modules/sax`, at("sax", v)])),
        lock: new Map([["node_modules/sax", at("sax", version)]]),
        times: new Map([["sax", { [version]: published.published }]]),
        security: new Map(),
        cut
      });
    // 12 days old: a new major waits 2 more, for 0.x a new minor too.
    expect(recent("2.0.0", ["1.6.1"])).toEqual([{ ...published, version: "2.0.0" }]);
    expect(recent("0.13.4", ["0.10.1"])).toEqual([{ ...published, version: "0.13.4" }]);
    expect(recent("1.7.0", ["1.6.1"])).toEqual([]);
    // A line another copy had, or a package the tree did not have: no upgrade to a new major.
    expect(recent("2.0.0", ["1.6.1", "2.0.0-rc.1"])).toEqual([]);
    expect(recent("2.0.1", ["1.6.1", "2.0.0"])).toEqual([]);
    expect(recent("2.0.0", [])).toEqual([]);
  });

  it("checks an alias by the package it installs, and fails a version of unknown date", () => {
    const aliased = new Map([
      ["node_modules/string-width-cjs", at("string-width", "4.2.4")],
      ["node_modules/unknown", at("unknown", "1.0.0")]
    ]);
    expect(script.recentVersions({ base, lock: aliased, times, security: new Map(), cut })).toEqual(
      [
        { name: "string-width", version: "4.2.4", published: "2026-12-10T00:00:00.000Z" },
        { name: "unknown", version: "1.0.0", published: null }
      ]
    );
  });
});

describe("a deprecated version in the lockfile after the update", () => {
  const registry = (name: string) => `https://registry.npmjs.org/${name}/-/${name}.tgz`;
  const at = (version: string, name?: string): TreeEntry => ({
    ...(name ? { name } : {}),
    version,
    resolved: registry(name ?? "package")
  });
  const eol = "Old versions of glob are not supported";
  const before: Record<string, TreeEntry> = {
    "": { version: "1.0.0" },
    "node_modules/glob": at("10.4.5"),
    "node_modules/jest/node_modules/moved": at("2.0.0"),
    "node_modules/string-width-cjs": at("4.2.3", "string-width"),
    "node_modules/whatwg-encoding": at("3.1.0")
  };
  const after: Record<string, TreeEntry> = {
    "": { version: "1.0.0" },
    "node_modules/glob": at("10.5.0"),
    "node_modules/moved": at("2.0.0"),
    // An alias: string-width installed as string-width-cjs (another package on npm).
    "node_modules/string-width-cjs": at("4.2.4", "string-width"),
    "node_modules/inflight": at("1.0.6"),
    "node_modules/whatwg-encoding": at("3.1.1"),
    "node_modules/local": { version: "1.0.0", link: true },
    "node_modules/uniffi": { version: "0.1.0", resolved: "git+https://github.com/a/b.git#0123" }
  };
  const deprecations = new Map<string, unknown>([
    ["glob@10.4.5", eol],
    ["glob@10.5.0", eol],
    ["moved@2.0.0", "Moved only"],
    ["string-width@4.2.3", undefined],
    ["string-width@4.2.4", "Broken release"],
    ["inflight@1.0.6", "Leaks memory"],
    ["whatwg-encoding@3.1.0", "Use @exodus/bytes"],
    ["whatwg-encoding@3.1.1", "Use @exodus/bytes instead"],
    ["uniffi@0.1.0", "Not from npm's registry"]
  ]);

  it("fails the check, but a copy only moved, or a package <ref> had under the same notice", () => {
    expect(script.deprecatedArrivals({ before, after, deprecations })).toEqual({
      failing: [
        { name: "inflight", version: "1.0.6", notice: "Leaks memory" },
        // The alias, by the package it installs.
        { name: "string-width", version: "4.2.4", notice: "Broken release" },
        // Another notice than <ref>'s version had.
        { name: "whatwg-encoding", version: "3.1.1", notice: "Use @exodus/bytes instead" }
      ],
      accepted: [],
      unused: []
    });
  });

  it("passes when accepted by hand, which the report notes, and an unused acceptance is named", () => {
    const accepted = script.parseAccepted(
      "inflight@1.0.6  @scope/none@1.0.0\n whatwg-encoding@3.1.1 glob@10.5.0"
    );
    expect(script.deprecatedArrivals({ before, after, deprecations, accepted })).toEqual({
      failing: [{ name: "string-width", version: "4.2.4", notice: "Broken release" }],
      accepted: [
        { name: "inflight", version: "1.0.6", notice: "Leaks memory" },
        { name: "whatwg-encoding", version: "3.1.1", notice: "Use @exodus/bytes instead" }
      ],
      unused: ["@scope/none@1.0.0"]
    });
  });

  it("is accepted by its name@version, a scoped name's included", () => {
    expect([...script.parseAccepted("@types/glob@8.1.0,inflight@1.0.6")]).toEqual([
      "@types/glob@8.1.0",
      "inflight@1.0.6"
    ]);
    expect(script.parseAccepted(undefined).size).toBe(0);
    expect(script.parseAccepted("  ").size).toBe(0);
    for (const wrong of ["inflight", "@types/glob", "inflight@"]) {
      expect(() => script.parseAccepted(wrong)).toThrow("is not name@version");
    }
  });
});

describe("the packages to replace", () => {
  const registry = (name: string) => `https://registry.npmjs.org/${name}/-/${name}.tgz`;
  const at = (version: string, dependencies?: Record<string, string>): TreeEntry => ({
    version,
    resolved: registry("package"),
    ...(dependencies ? { dependencies } : {})
  });
  const eslint = "This version is no longer supported.";
  const glob = "Old versions of glob are not supported";
  const encoding = "Use @exodus/bytes instead";
  const users = Object.fromEntries(
    ["u7", "u2", "u1", "u4", "u3", "u6", "u5"].map((name) => [
      `node_modules/${name}`,
      name === "u6"
        ? { ...at("1.0.0"), optionalDependencies: { "whatwg-encoding": "^3.1.1" } }
        : at("1.0.0", { "whatwg-encoding": "^3.1.1" })
    ])
  );
  const tree: Record<string, TreeEntry> = {
    "": {
      version: "1.0.0",
      dependencies: { expo: "58.1.2" },
      devDependencies: { eslint: "9.39.5", jest: "30.0.0" }
    },
    "node_modules/eslint": at("9.39.5"),
    "node_modules/@typescript-eslint/utils": at("8.0.0", { eslint: "^9.0.0" }),
    "node_modules/expo": at("58.1.2", { "@expo/cli": "58.1.24" }),
    "node_modules/@expo/cli": at("58.1.24", { glob: "^13.0.0" }),
    "node_modules/@expo/cli/node_modules/glob": at("13.0.7"),
    "node_modules/glob": at("14.0.0"),
    // Resolves to node_modules/glob, which is not deprecated: no user of a copy to replace.
    "node_modules/fresh": at("1.0.0", { glob: "^14.0.0" }),
    "node_modules/jest": at("30.0.0", { glob: "^10.3.10" }),
    "node_modules/jest/node_modules/glob": at("10.5.0"),
    "node_modules/rimraf": at("3.0.2", { glob: "^7.1.3" }),
    "node_modules/rimraf/node_modules/glob": at("7.2.3", { inflight: "^1.0.4" }),
    "node_modules/inflight": at("1.0.6"),
    "node_modules/whatwg-encoding": at("3.1.1"),
    ...users
  };
  const deprecations = new Map<string, unknown>([
    ["eslint@9.39.5", eslint],
    ["eslint@10.0.0", undefined],
    ["glob@13.0.7", glob],
    ["glob@10.5.0", glob],
    ["glob@7.2.3", glob],
    ["glob@14.0.0", undefined],
    ["inflight@1.0.6", "Leaks memory"],
    ["whatwg-encoding@3.1.1", encoding]
  ]);
  const latest = new Map([
    ["eslint", "10.0.0"],
    ["glob", "14.0.0"],
    ["inflight", "1.0.6"],
    ["whatwg-encoding", "3.1.1"]
  ]);

  it("list each deprecated package, direct or not, its users and the version to install instead", () => {
    expect(script.toReplaceList({ tree, deprecations, latest })).toEqual([
      {
        name: "eslint",
        installed: ["9.39.5"],
        usedBy: "the app, @typescript-eslint/utils",
        supported: "10.0.0",
        notices: [eslint]
      },
      {
        // Every deprecated copy on one line, by the users that resolve to them.
        name: "glob",
        installed: ["13.0.7", "10.5.0", "7.2.3"],
        usedBy: "@expo/cli, jest, rimraf",
        supported: "14.0.0",
        notices: [glob]
      },
      // Its latest is deprecated too: none to install instead.
      {
        name: "inflight",
        installed: ["1.0.6"],
        usedBy: "glob",
        supported: null,
        notices: ["Leaks memory"]
      },
      {
        name: "whatwg-encoding",
        installed: ["3.1.1"],
        usedBy: "u1, u2, u3, u4, u5, +2",
        supported: null,
        notices: [encoding]
      }
    ]);
  });

  it("name no version to install instead whose deprecation is unknown", () => {
    const unknown = new Map(deprecations);
    unknown.delete("eslint@10.0.0");
    const [first] = script.toReplaceList({ tree, deprecations: unknown, latest });
    expect(first).toMatchObject({ name: "eslint", supported: null });
  });
});

describe("the pull request's tables", () => {
  it("list each update and what was not applied, by name, with no duplicate", () => {
    const tables = script.reportTables({
      changes: [
        { name: "react-i18next", from: "18.0.1", to: "18.0.3", kind: "patch" },
        { name: "actions/setup-node", from: "v7.1.0", to: "v7.2.0", kind: "action" }
      ],
      notApplied: [
        { name: "typescript", version: "7.0.2", reason: "a | b" },
        { name: "typescript", version: "7.0.2", reason: "a | b" }
      ]
    });
    expect(tables).toBe(
      [
        "| Package | Before | After | Type |",
        "| --- | --- | --- | --- |",
        "| actions/setup-node | v7.1.0 | v7.2.0 | action |",
        "| react-i18next | 18.0.1 | 18.0.3 | patch |",
        "",
        "### Not applied",
        "",
        "| Package | Version | Why |",
        "| --- | --- | --- |",
        "| typescript | 7.0.2 | a \\| b |",
        "",
        "### To replace",
        "",
        "Nothing.",
        ""
      ].join("\n")
    );
  });

  it("keep each cell in its column, whatever backslashes, pipes or line breaks its text has", () => {
    const tables = script.reportTables({
      changes: [],
      notApplied: [{ name: "a\\|b", version: "1.0.0", reason: "C:\\dir\\ | x\\\nnext line" }]
    });
    const row = tables.split("\n").find((line) => line.startsWith("| a"));
    // Backslashes doubled before the pipes are escaped: no pipe of the text ends a cell.
    expect(row).toBe("| a\\\\\\|b | 1.0.0 | C:\\\\dir\\\\ \\| x\\\\ next line |");
    // GitHub splits a row on each pipe that no backslash precedes: 3 cells, 4 separators.
    expect(row?.split(/(?<!\\)\|/)).toHaveLength(5);
  });

  it("list what to replace, each author's notice as plain text kept in its cell", () => {
    const notice =
      "Use @someone's fork: [click](https://example.com) <img src=x onerror=alert(1)> `rm -rf` " +
      `a | b\nnext line ${"x".repeat(300)}`;
    const tables = script.reportTables({
      changes: [],
      notApplied: [],
      toReplace: [
        {
          name: "whatwg-encoding",
          installed: ["3.1.1"],
          usedBy: "jsdom",
          supported: null,
          notices: [notice]
        },
        {
          name: "glob",
          installed: ["13.0.7", "10.5.0"],
          usedBy: "the app, jest",
          supported: "14.0.0",
          notices: ["Old"]
        }
      ]
    });
    const lines = tables.split("\n");
    const section = lines.slice(lines.indexOf("### To replace"));
    expect(section.slice(0, 5)).toEqual([
      "### To replace",
      "",
      "| Package | Installed | Used by | Supported version | Author's notice |",
      "| --- | --- | --- | --- | --- |",
      "| glob | 13.0.7, 10.5.0 | the app, jest | 14.0.0 | `Old` |"
    ]);
    // The row ends the section: the notice's line break broke none.
    expect(section.slice(6)).toEqual([""]);
    // GitHub splits a row on each pipe that no backslash precedes: 5 cells.
    const cells = section[5]
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((text) => text.trim());
    expect(cells.slice(0, 4)).toEqual(["whatwg-encoding", "3.1.1", "jsdom", "none"]);
    // One code span: no backtick of the notice closes it, so no mention, link nor HTML renders.
    expect(cells[4]).toMatch(/^`[^`\n]+`$/);
    expect(cells[4]).toContain(
      "`Use @someone's fork: [click](https://example.com) <img src=x onerror=alert(1)> " +
        "'rm -rf' a \\| b next line xxx"
    );
    // 200 characters at most.
    expect(Array.from(script.noticeText(notice))).toHaveLength(201);
    expect(cells[4].endsWith("x…`")).toBe(true);
  });
});

describe("the routine", () => {
  it("runs from npm's script, and replaces Dependabot for the GitHub Actions", () => {
    const { scripts } = packageJson as { scripts: Record<string, string> };
    expect(scripts["deps:update"]).toBe("scripts/update-deps.sh");
    // Executable by its owner (npm runs the file itself).
    expect(fs.statSync(join(ROOT, "scripts", "update-deps.sh")).mode & 0o100).toBe(0o100);
    expect(fs.existsSync(join(ROOT, ".github", "dependabot.yml"))).toBe(false);
  });
});
