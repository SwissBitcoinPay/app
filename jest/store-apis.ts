/**
 * Google Play Developer API v3 (edits), App Store Connect API and Claude's Messages API, as
 * scripts/store-release.js uses them, each with its own sign-in: tokens and signed assertions are
 * checked as the stores check them (signature, issuer, audience, lifetime), the API key and headers
 * as Anthropic does. The state is plain data that a test sets and reads; `failNext` makes the next
 * matching request fail (an HTTP status or no answer at all), once.
 */

// Node's modules, typed here: the app's TypeScript has no Node types.
type KeyObject = { asymmetricKeyType?: string };
const crypto = jest.requireActual<{
  verify(
    algorithm: string,
    data: Uint8Array,
    key: KeyObject | { key: KeyObject; dsaEncoding: "ieee-p1363" },
    signature: Uint8Array
  ): boolean;
}>("crypto");

export type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
export type FakeFetch = (url: string, init?: FetchInit) => Promise<Response>;

/** A request a test makes fail once: with `status`, or with no answer when `status` is null. */
type Failure = { method: string; path: RegExp; status: number | null };

function json(body: unknown, status = 200): Response {
  // A 204 has no body at all: Response refuses even an empty one.
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The header and claims of a JWT whose signature `key` verifies, or null. */
function verifiedJwt(
  token: string,
  alg: "RS256" | "ES256",
  key: KeyObject
): { header: Record<string, unknown>; claims: Record<string, unknown> } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const decode = (part: string) => {
    try {
      return JSON.parse(new TextDecoder().decode(fromBase64Url(part))) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  const header = decode(parts[0]);
  const claims = decode(parts[1]);
  if (!header || !claims || header.alg !== alg) return null;
  const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = fromBase64Url(parts[2]);
  const ok =
    alg === "ES256"
      ? crypto.verify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, signature)
      : crypto.verify("sha256", data, key, signature);
  return ok ? { header, claims } : null;
}

/** Shared by both fakes: the request log and the failures a test asked for. */
class FakeApi {
  /** The requests made, in order: "METHOD /path". */
  readonly requests: string[] = [];
  private readonly failures: Failure[] = [];

  failNext(method: string, path: RegExp, status: number | null): void {
    this.failures.push({ method, path, status });
  }

  /** The failure asked for this request, taken out of the list; undefined when none. */
  protected takeFailure(method: string, path: string): Failure | undefined {
    const index = this.failures.findIndex(
      (failure) => failure.method === method && failure.path.test(path)
    );
    return index === -1 ? undefined : this.failures.splice(index, 1)[0];
  }

  protected async answer(
    url: string,
    init: FetchInit | undefined,
    handle: (method: string, url: URL, body: string) => Response
  ): Promise<Response> {
    const method = init?.method ?? "GET";
    const parsed = new URL(url);
    this.requests.push(`${method} ${parsed.pathname}`);
    const failure = this.takeFailure(method, parsed.pathname);
    if (failure) {
      if (failure.status === null) throw new TypeError("fetch failed");
      return json({ error: { message: "Failure asked by the test" } }, failure.status);
    }
    return handle(method, parsed, init?.body ?? "");
  }
}

// --- Google Play --------------------------------------------------------------------------------

export type PlayRelease = {
  versionCodes?: string[];
  status: string;
  releaseNotes?: { language: string; text: string }[];
};

const PLAY_HOST = "androidpublisher.googleapis.com";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PLAY_STATUSES = new Set(["draft", "inProgress", "halted", "completed"]);

export class FakeGooglePlay extends FakeApi {
  /** The app bundles uploaded (any track). */
  bundles: number[] = [];
  /** The store listing's languages. */
  listings: string[] = ["en-US"];
  /** The production track's releases, as committed. */
  production: PlayRelease[] = [];
  /** Changes sent for review that Google has not reviewed yet. */
  inReview = false;
  /** Each commit, with its query (`changesInReviewBehavior`…). */
  readonly commits: Record<string, string>[] = [];
  /** The edits open: their production track. */
  readonly edits = new Map<string, PlayRelease[]>();
  private readonly tokens = new Set<string>();
  private nextId = 1;

  constructor(
    readonly packageName: string,
    private readonly clientEmail: string,
    private readonly publicKey: KeyObject
  ) {
    super();
  }

  readonly fetch: FakeFetch = (url, init) =>
    this.answer(url, init, (method, parsed, body) => {
      if (parsed.href === TOKEN_URL) return this.token(method, body);
      if (parsed.host !== PLAY_HOST) return json({}, 404);
      if (!this.tokens.has(init?.headers?.Authorization?.replace(/^Bearer /, "") ?? "")) {
        return json({ error: { message: "Request had invalid authentication credentials." } }, 401);
      }
      return this.play(method, parsed, body);
    });

  private token(method: string, body: string): Response {
    const form = new URLSearchParams(body);
    const jwt = verifiedJwt(form.get("assertion") ?? "", "RS256", this.publicKey);
    const claims = jwt?.claims;
    if (
      method !== "POST" ||
      form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer" ||
      !claims ||
      claims.iss !== this.clientEmail ||
      claims.aud !== TOKEN_URL ||
      claims.scope !== "https://www.googleapis.com/auth/androidpublisher" ||
      typeof claims.iat !== "number" ||
      typeof claims.exp !== "number" ||
      claims.exp <= claims.iat ||
      claims.exp - claims.iat > 3600
    ) {
      return json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, 400);
    }
    const token = `play-token-${this.nextId++}`;
    this.tokens.add(token);
    return json({ access_token: token, expires_in: 3600, token_type: "Bearer" });
  }

  private play(method: string, url: URL, body: string): Response {
    const prefix = `/androidpublisher/v3/applications/${this.packageName}/edits`;
    if (!url.pathname.startsWith(prefix)) {
      return json({ error: { message: "Package not found." } }, 404);
    }
    const rest = url.pathname.slice(prefix.length);
    if (rest === "" && method === "POST") {
      const id = `edit-${this.nextId++}`;
      this.edits.set(id, structuredClone(this.production));
      return json({ id, expiryTimeSeconds: "0" });
    }
    const match = /^\/([^/:]+)(.*)$/.exec(rest);
    const edit = match ? this.edits.get(match[1]) : undefined;
    if (!match || !edit) return json({ error: { message: "Edit not found." } }, 404);
    const [, id, action] = match;
    if (action === "/bundles" && method === "GET") {
      return json({ bundles: this.bundles.map((versionCode) => ({ versionCode })) });
    }
    if (action === "/listings" && method === "GET") {
      return json({
        listings: this.listings.map((language) => ({ language, title: "sattle.me" }))
      });
    }
    if (action === "/tracks/production" && method === "GET") {
      return json({ track: "production", releases: edit });
    }
    if (action === "/tracks/production" && method === "PUT") {
      const releases = (JSON.parse(body) as { releases?: PlayRelease[] }).releases ?? [];
      for (const release of releases) {
        if (!PLAY_STATUSES.has(release.status)) {
          return json({ error: { message: "Invalid status." } }, 400);
        }
        for (const code of release.versionCodes ?? []) {
          if (!this.bundles.includes(Number(code))) {
            return json({ error: { message: `Version code ${code} not found.` } }, 400);
          }
        }
        for (const note of release.releaseNotes ?? []) {
          if (!this.listings.includes(note.language) || [...note.text].length > 500) {
            return json({ error: { message: "Invalid release notes." } }, 400);
          }
        }
      }
      this.edits.set(id, releases);
      return json({ track: "production", releases });
    }
    if (action === ":commit" && method === "POST") {
      const query = Object.fromEntries(url.searchParams);
      if (this.inReview && query.changesInReviewBehavior === "ERROR_IF_IN_REVIEW") {
        return json({ error: { message: "Changes are currently in review." } }, 400);
      }
      this.commits.push(query);
      this.production = edit;
      this.edits.delete(id);
      if (query.changesNotSentForReview !== "true") this.inReview = true;
      return json({ id });
    }
    if (action === "" && method === "DELETE") {
      this.edits.delete(id);
      return json(undefined, 204);
    }
    return json({ error: { message: "Not found." } }, 404);
  }
}

// --- App Store Connect --------------------------------------------------------------------------

export type AscBuild = {
  id: string;
  version: string;
  preReleaseVersion: string;
  processingState: string;
  expired?: boolean;
  /** Reads before a PROCESSING build becomes VALID. */
  readsUntilValid?: number;
};
export type AscLocalization = { id: string; locale: string; whatsNew: string | null };
export type AscVersion = {
  id: string;
  versionString: string;
  state: string;
  releaseType: string;
  buildId: string | null;
  localizations: AscLocalization[];
  phasedRelease?: { id: string; state: string };
};
export type AscSubmission = {
  id: string;
  state: string;
  items: { id: string; versionId: string; state: string }[];
};

const ASC_HOST = "api.appstoreconnect.apple.com";
const EDITABLE = new Set(["PREPARE_FOR_SUBMISSION", "READY_FOR_REVIEW", "DEVELOPER_REJECTED"]);

function ascError(status: number, detail: string): Response {
  return json(
    { errors: [{ status: String(status), code: "ERROR", title: detail, detail }] },
    status
  );
}

export class FakeAppStoreConnect extends FakeApi {
  builds: AscBuild[] = [];
  versions: AscVersion[] = [];
  submissions: AscSubmission[] = [];
  /** The locales a new version gets, copied from the app's previous version. */
  locales: string[] = ["en-US"];
  private nextId = 1;

  constructor(
    readonly appId: string,
    private readonly keyId: string,
    private readonly issuerId: string,
    private readonly publicKey: KeyObject
  ) {
    super();
  }

  readonly fetch: FakeFetch = (url, init) =>
    this.answer(url, init, (method, parsed, body) => {
      if (parsed.host !== ASC_HOST) return json({}, 404);
      const jwt = verifiedJwt(
        init?.headers?.Authorization?.replace(/^Bearer /, "") ?? "",
        "ES256",
        this.publicKey
      );
      const claims = jwt?.claims;
      if (
        !jwt ||
        !claims ||
        jwt.header.kid !== this.keyId ||
        claims.iss !== this.issuerId ||
        claims.aud !== "appstoreconnect-v1" ||
        typeof claims.iat !== "number" ||
        typeof claims.exp !== "number" ||
        claims.exp <= claims.iat ||
        claims.exp - claims.iat > 20 * 60
      ) {
        return ascError(401, "Authentication credentials are missing or invalid.");
      }
      return this.route(method, parsed, body ? (JSON.parse(body) as { data: AnyData }) : null);
    });

  private version(id: string): AscVersion | undefined {
    return this.versions.find((version) => version.id === id);
  }

  private versionJson(version: AscVersion) {
    return {
      type: "appStoreVersions",
      id: version.id,
      attributes: {
        platform: "IOS",
        versionString: version.versionString,
        appVersionState: version.state,
        releaseType: version.releaseType
      }
    };
  }

  private route(method: string, url: URL, body: { data: AnyData } | null): Response {
    const path = url.pathname;
    const query = url.searchParams;
    let match: RegExpExecArray | null;

    if (path === "/v1/builds" && method === "GET") {
      if (query.get("filter[app]") !== this.appId) return json({ data: [] });
      const found = this.builds.filter(
        (build) =>
          build.version === query.get("filter[version]") &&
          build.preReleaseVersion === query.get("filter[preReleaseVersion.version]") &&
          query.get("filter[preReleaseVersion.platform]") === "IOS"
      );
      for (const build of found) {
        if (build.processingState === "PROCESSING" && build.readsUntilValid !== undefined) {
          if (build.readsUntilValid <= 0) build.processingState = "VALID";
          else build.readsUntilValid--;
        }
      }
      return json({
        data: found.map((build) => ({
          type: "builds",
          id: build.id,
          attributes: {
            version: build.version,
            processingState: build.processingState,
            expired: build.expired ?? false
          }
        }))
      });
    }

    if ((match = /^\/v1\/apps\/([^/]+)\/appStoreVersions$/.exec(path)) && method === "GET") {
      if (match[1] !== this.appId) return ascError(404, "App not found.");
      const found = this.versions.filter(
        (version) =>
          query.get("filter[platform]") === "IOS" &&
          (!query.has("filter[versionString]") ||
            version.versionString === query.get("filter[versionString]"))
      );
      return json({ data: found.map((version) => this.versionJson(version)) });
    }

    if (path === "/v1/appStoreVersions" && method === "POST") {
      const data = body!.data;
      if (data.relationships?.app?.data?.id !== this.appId) return ascError(404, "No app.");
      if (this.versions.some((version) => EDITABLE.has(version.state))) {
        return ascError(409, "You cannot create a new version of the App in the current state.");
      }
      const id = `version-${this.nextId++}`;
      const version: AscVersion = {
        id,
        versionString: String(data.attributes?.versionString),
        state: "PREPARE_FOR_SUBMISSION",
        releaseType: String(data.attributes?.releaseType ?? "MANUAL"),
        buildId: data.relationships?.build?.data?.id ?? null,
        localizations: this.locales.map((locale) => ({
          id: `localization-${this.nextId++}`,
          locale,
          whatsNew: null
        }))
      };
      this.versions.push(version);
      return json({ data: this.versionJson(version) }, 201);
    }

    if ((match = /^\/v1\/appStoreVersions\/([^/]+)(\/.*)?$/.exec(path))) {
      const version = this.version(match[1]);
      if (!version) return ascError(404, "No version.");
      const sub = match[2] ?? "";
      if (sub === "" && method === "PATCH") {
        if (!EDITABLE.has(version.state)) return ascError(409, "The version cannot be edited.");
        const data = body!.data;
        if (data.attributes?.releaseType) version.releaseType = String(data.attributes.releaseType);
        const buildId = data.relationships?.build?.data?.id;
        if (buildId) {
          const build = this.builds.find((item) => item.id === buildId);
          if (!build || build.processingState !== "VALID") return ascError(409, "Invalid build.");
          version.buildId = buildId;
        }
        return json({ data: this.versionJson(version) });
      }
      if (sub === "/build" && method === "GET") {
        return json({ data: version.buildId ? { type: "builds", id: version.buildId } : null });
      }
      if (sub === "/appStoreVersionLocalizations" && method === "GET") {
        return json({
          data: version.localizations.map((localization) => ({
            type: "appStoreVersionLocalizations",
            id: localization.id,
            attributes: { locale: localization.locale, whatsNew: localization.whatsNew }
          }))
        });
      }
      if (sub === "/appStoreVersionPhasedRelease" && method === "GET") {
        const phased = version.phasedRelease;
        return json({
          data: phased
            ? {
                type: "appStoreVersionPhasedReleases",
                id: phased.id,
                attributes: { phasedReleaseState: phased.state }
              }
            : null
        });
      }
      return ascError(404, "Not found.");
    }

    if ((match = /^\/v1\/appStoreVersionPhasedReleases\/([^/]+)$/.exec(path))) {
      const version = this.versions.find((item) => item.phasedRelease?.id === match![1]);
      if (!version || method !== "DELETE") return ascError(404, "Not found.");
      version.phasedRelease = undefined;
      return json(undefined, 204);
    }

    if ((match = /^\/v1\/appStoreVersionLocalizations\/([^/]+)$/.exec(path))) {
      const localization = this.versions
        .flatMap((version) => version.localizations)
        .find((item) => item.id === match![1]);
      if (!localization || method !== "PATCH") return ascError(404, "Not found.");
      const whatsNew = body!.data.attributes?.whatsNew;
      if (typeof whatsNew === "string" && [...whatsNew].length > 4000) {
        return ascError(409, "whatsNew is too long.");
      }
      localization.whatsNew = typeof whatsNew === "string" ? whatsNew : null;
      return json({ data: { type: "appStoreVersionLocalizations", id: localization.id } });
    }

    if (path === "/v1/reviewSubmissions" && method === "GET") {
      const states = (query.get("filter[state]") ?? "").split(",").filter(Boolean);
      const found = this.submissions.filter(
        (submission) =>
          query.get("filter[app]") === this.appId &&
          query.get("filter[platform]") === "IOS" &&
          (states.length === 0 || states.includes(submission.state))
      );
      return json({
        data: found.map((submission) => ({
          type: "reviewSubmissions",
          id: submission.id,
          attributes: { platform: "IOS", state: submission.state }
        }))
      });
    }

    if (path === "/v1/reviewSubmissions" && method === "POST") {
      if (body!.data.relationships?.app?.data?.id !== this.appId) return ascError(404, "No app.");
      if (this.submissions.some((submission) => submission.state === "READY_FOR_REVIEW")) {
        return ascError(409, "A review submission is already being prepared.");
      }
      const submission: AscSubmission = {
        id: `submission-${this.nextId++}`,
        state: "READY_FOR_REVIEW",
        items: []
      };
      this.submissions.push(submission);
      return json(
        { data: { type: "reviewSubmissions", id: submission.id, attributes: submission } },
        201
      );
    }

    if ((match = /^\/v1\/reviewSubmissions\/([^/]+)(\/items)?$/.exec(path))) {
      const submission = this.submissions.find((item) => item.id === match![1]);
      if (!submission) return ascError(404, "No review submission.");
      if (match[2] && method === "GET") {
        return json({
          data: submission.items.map((item) => ({
            type: "reviewSubmissionItems",
            id: item.id,
            attributes: { state: item.state },
            relationships:
              query.get("include") === "appStoreVersion"
                ? { appStoreVersion: { data: { type: "appStoreVersions", id: item.versionId } } }
                : {}
          }))
        });
      }
      if (!match[2] && method === "PATCH" && body!.data.attributes?.submitted === true) {
        if (submission.state !== "READY_FOR_REVIEW") return ascError(409, "Already submitted.");
        const items = submission.items.filter((item) => item.state !== "REMOVED");
        if (items.length === 0) return ascError(409, "The review submission has no item.");
        for (const item of items) {
          const version = this.version(item.versionId)!;
          if (!version.buildId) return ascError(409, "The version has no build.");
          if (version.localizations.some((localization) => !localization.whatsNew)) {
            return ascError(409, "What's New is required.");
          }
        }
        submission.state = "WAITING_FOR_REVIEW";
        for (const item of items) this.version(item.versionId)!.state = "WAITING_FOR_REVIEW";
        return json({ data: { type: "reviewSubmissions", id: submission.id } });
      }
      return ascError(404, "Not found.");
    }

    if (path === "/v1/reviewSubmissionItems" && method === "POST") {
      const data = body!.data;
      const submission = this.submissions.find(
        (item) => item.id === data.relationships?.reviewSubmission?.data?.id
      );
      const versionId = data.relationships?.appStoreVersion?.data?.id;
      if (!submission || !versionId || !this.version(versionId)) {
        return ascError(404, "Not found.");
      }
      const item = { id: `item-${this.nextId++}`, versionId, state: "READY_FOR_REVIEW" };
      submission.items.push(item);
      this.version(versionId)!.state = "READY_FOR_REVIEW";
      return json({ data: { type: "reviewSubmissionItems", id: item.id } }, 201);
    }

    return ascError(404, "Not found.");
  }
}

/** The data of a JSON:API request body, as the fake reads it. */
type AnyData = {
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id?: string } }>;
};

// --- Claude (Messages API) ----------------------------------------------------------------------

const CLAUDE_HOST = "api.anthropic.com";

/** The answer of the Messages API whose JSON text is `answer`, stopped for `stopReason`. */
export function claudeMessage(answer: unknown, stopReason = "end_turn"): unknown {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "test-model",
    stop_reason: stopReason,
    content: [
      { type: "thinking", thinking: "", signature: "test-signature" },
      { type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }
    ],
    usage: { input_tokens: 1000, output_tokens: 500 }
  };
}

/** The request body the fake reads. */
export type ClaudeRequest = {
  model: string;
  max_tokens: number;
  fallbacks?: unknown;
  system: string;
  messages: { role: string; content: string }[];
  output_config?: { format?: { type?: string; schema?: unknown } };
};

export class FakeClaude extends FakeApi {
  /** The answers to give, in order: each one a Messages API answer (claudeMessage). */
  answers: unknown[] = [];
  /** The bodies of the requests answered. */
  readonly bodies: ClaudeRequest[] = [];

  constructor(private readonly apiKey: string) {
    super();
  }

  readonly fetch: FakeFetch = (url, init) =>
    this.answer(url, init, (method, parsed, body) => {
      const headers = init?.headers ?? {};
      const error = (status: number, type: string, message: string) =>
        json({ type: "error", error: { type, message } }, status);
      if (parsed.host !== CLAUDE_HOST || parsed.pathname !== "/v1/messages" || method !== "POST") {
        return error(404, "not_found_error", "Not found.");
      }
      if (headers["x-api-key"] !== this.apiKey) {
        return error(401, "authentication_error", "invalid x-api-key");
      }
      if (headers["anthropic-version"] !== "2026-10-21") {
        return error(400, "invalid_request_error", "anthropic-version: unknown version");
      }
      if (headers["Content-Type"] !== "application/json") {
        return error(400, "invalid_request_error", "Content-Type: expected application/json");
      }
      const request = JSON.parse(body) as ClaudeRequest;
      if (
        request.fallbacks !== undefined &&
        headers["anthropic-beta"] !== "server-side-fallback-2026-07-01"
      ) {
        return error(400, "invalid_request_error", "fallbacks: requires its beta header");
      }
      if (
        typeof request.model !== "string" ||
        typeof request.max_tokens !== "number" ||
        !Array.isArray(request.messages) ||
        request.messages.length === 0 ||
        request.messages.at(-1)?.role !== "user"
      ) {
        return error(400, "invalid_request_error", "Invalid request.");
      }
      this.bodies.push(request);
      const answer = this.answers.shift();
      if (answer === undefined) throw new Error("FakeClaude: no answer left for this request.");
      return json(answer);
    });
}
