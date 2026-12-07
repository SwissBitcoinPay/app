// The production release of a version on a store, once EAS Build built it and EAS Submit uploaded
// it (.eas/workflows/release-production.yml): the version prepared with its "What's new" in every
// language, released to every user once the store approves it, and sent for review.
//
// The "What's new" first, before any request to the store: Claude (Messages API) writes it from the
// version's release notes (release-notes/<version>/), within the store's rules, and each text is
// checked (scripts/store-notes.js). An answer refused by the checks is asked again once, with its
// faults; a second refusal stops the release before the store. The texts are written to the job's
// output.
//
//   node scripts/store-release.js google-play <version> <versionCode>
//   node scripts/store-release.js app-store <version> <buildNumber>
//
// - Google Play (Google Play Developer API v3, edits): the version code EAS Submit uploaded (to the
//   internal track) becomes the production track's release, `completed` (every user, no staged
//   rollout), with its release notes in the store listing's languages, and the edit is committed:
//   Google Play reviews it, then publishes it. A commit never cancels changes in review
//   (`ERROR_IF_IN_REVIEW`; the API's default cancels them).
// - App Store (App Store Connect API): once Apple processed the build, the App Store version of
//   `version` (created when there is none) gets this build, "What's New" in every one of its
//   localizations, a release as soon as App Review approves it (`AFTER_APPROVAL`) without a phased
//   release, and is submitted for review.
//
// Run again after any failure: each step reads the store first and does only what is missing, and
// a version already sent for review is left as it is. A request that changes nothing on the store
// (GET, PUT, PATCH, DELETE) is tried again after a network failure, HTTP 429 or 5xx; one that
// creates something (POST) never is: running the script again finds what it created. Each run asks
// Claude for the notes again: a version still being prepared gets the new run's texts.
//
// The keys, from the job's environment (EAS environment variables, production, secret):
// - ANTHROPIC_API_KEY: a Claude API key; STORE_NOTES_MODEL (not secret): the model that writes the
//   notes, a Claude model id;
// - GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: the path of the JSON key of a Google Cloud service account
//   that the Play Console allows to release the app;
// - APP_STORE_CONNECT_API_PRIVATE_KEY: the path of an App Store Connect API key (.p8), whose role
//   can submit for review (App Manager); APP_STORE_CONNECT_API_KEY_ID: its key ID;
//   APP_STORE_CONNECT_API_ISSUER_ID: the team's issuer ID. The key's variable is never named
//   APP_STORE_CONNECT_API_KEY: fastlane pilot, which EAS Submit runs in the submit_ios job with the
//   same EAS environment, reads that name as its `api_key` option (a Hash) and fails on a path.
// They never leave the job: no key, token nor signed assertion is written to the output. Node's
// built-in modules only, and this folder's scripts: no package runs next to the keys.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { readReleaseNotes } = require("./release-notes");
const {
  STORES,
  noteLanguageOf,
  readStoreNotesAnswer,
  storeNotesRequest
} = require("./store-notes");

const PROJECT_ROOT = path.join(__dirname, "..");

/** The production app's Android application id (app.config.ts, production variant). */
const PACKAGE_NAME = "ch.swissbitcoinpay.checkout";

/** A store version: MAJOR.MINOR.PATCH, as package.json's. */
const VERSION = /^\d+\.\d+\.\d+$/;

/** A versionCode / buildNumber: a positive integer (app.config.ts, getBuildNumber). */
const BUILD_NUMBER = /^[1-9]\d{0,9}$/;

const GOOGLE_API = "https://androidpublisher.googleapis.com/androidpublisher/v3";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/androidpublisher";

const APPLE_API = "https://api.appstoreconnect.apple.com";
/** App Store Connect refuses a token that expires more than 20 minutes after it was issued. */
const APPLE_TOKEN_LIFETIME_S = 15 * 60;

/** A request without an answer within this time fails (or is tried again, see `call`). */
const REQUEST_TIMEOUT_MS = 30_000;

const CLAUDE_API = "https://api.anthropic.com/v1/messages";
const CLAUDE_API_VERSION = "2026-10-21";
/** The beta of the request's `fallbacks: "default"` (scripts/store-notes.js). */
const CLAUDE_BETA = "server-side-fallback-2026-07-01";
/** Claude writes the texts of 7 languages in a minute or two: the wait for its answer. */
const CLAUDE_TIMEOUT_MS = 10 * 60_000;
/** The answers asked of Claude, the second one with the faults of the first. */
const STORE_NOTES_ATTEMPTS = 2;

/** A Claude model id, as STORE_NOTES_MODEL gives it. */
const MODEL_ID = /^[a-z0-9][a-z0-9.-]{0,99}$/;

/** The waits before each new try of a request that changes nothing on the store. */
const RETRY_DELAYS_MS = [2_000, 10_000, 30_000];

/** Apple processes an uploaded build in minutes, at times more: the wait, and between two reads. */
const BUILD_PROCESSING_TIMEOUT_MS = 60 * 60_000;
const BUILD_PROCESSING_POLL_MS = 30_000;

/** The methods tried again after a failure: they create nothing, so a second try changes nothing. */
const RETRIED_METHODS = new Set(["GET", "PUT", "PATCH", "DELETE"]);

/** App Store version states in which its build, notes and release can still be set. */
const APPLE_EDITABLE_STATES = new Set([
  "PREPARE_FOR_SUBMISSION",
  "READY_FOR_REVIEW",
  "DEVELOPER_REJECTED"
]);

/** App Store version states once it was sent for review: from there, it is left as it is. */
const APPLE_SUBMITTED_STATES = new Set([
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "PENDING_APPLE_RELEASE",
  "PENDING_DEVELOPER_RELEASE",
  "PROCESSING_FOR_DISTRIBUTION",
  "READY_FOR_DISTRIBUTION",
  "ACCEPTED"
]);

/** The review submissions that are not over, by state. */
const APPLE_OPEN_SUBMISSION_STATES = [
  "READY_FOR_REVIEW",
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "UNRESOLVED_ISSUES"
];

/** The App Store Connect app id, which EAS Submit uses too (eas.json `submit.production.ios`). */
function appStoreAppId(easJsonFile = path.join(PROJECT_ROOT, "eas.json")) {
  const id = JSON.parse(fs.readFileSync(easJsonFile, "utf8"))?.submit?.production?.ios?.ascAppId;
  if (typeof id !== "string" || !/^\d+$/.test(id)) {
    throw new Error("eas.json: submit.production.ios.ascAppId is not an App Store Connect app id.");
  }
  return id;
}

/** `version` and `buildNumber` checked, and `version` the one package.json releases. */
function checkRelease(version, buildNumber, packageVersion) {
  if (!VERSION.test(String(version))) throw new Error(`Version "${version}": expected 1.2.3.`);
  if (!BUILD_NUMBER.test(String(buildNumber))) {
    throw new Error(`Build number "${buildNumber}": expected a positive integer.`);
  }
  if (version !== packageVersion) {
    throw new Error(`Version ${version} is not package.json's (${packageVersion}).`);
  }
}

// --- Requests ---------------------------------------------------------------------------------

/** What a store answered for a failed request: its own message, never more than a line. */
function failureText(text) {
  let detail = text;
  try {
    const body = JSON.parse(text);
    if (Array.isArray(body?.errors)) {
      // App Store Connect: { errors: [{ status, code, title, detail }] }.
      detail = body.errors.map((error) => error?.detail || error?.title || error?.code).join(" / ");
    } else if (typeof body?.error?.message === "string") {
      // Google: { error: { code, message, status } }.
      detail = body.error.message;
    } else if (typeof body?.error_description === "string" || typeof body?.error === "string") {
      // Google's token endpoint: { error, error_description }.
      detail = [body.error, body.error_description].filter(Boolean).join(": ");
    }
  } catch {
    // Not JSON: the text as is.
  }
  return String(detail).replace(/\s+/g, " ").trim().slice(0, 500);
}

/**
 * The JSON answer of a request (`{}` for an empty one), or null for HTTP 404 when `notFound` is
 * "null". `token` is called for each try, so that a token is never older than its lifetime.
 * `retry` tries again a request that creates nothing although its method is POST (a token, a
 * Claude answer). `headers`: the request's own; `timeoutMs`: its wait when not REQUEST_TIMEOUT_MS.
 */
async function call(
  env,
  { method, url, token, body, form, notFound, retry, headers: extraHeaders, timeoutMs }
) {
  const retried = retry === true || RETRIED_METHODS.has(method);
  const where = `${method} ${new URL(url).pathname}`;
  for (let attempt = 0; ; attempt++) {
    const last = !retried || attempt >= RETRY_DELAYS_MS.length;
    const headers = { Accept: "application/json", ...extraHeaders };
    if (token) headers.Authorization = `Bearer ${await token()}`;
    let payload;
    if (form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      payload = new URLSearchParams(form).toString();
    } else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    let response;
    try {
      response = await env.fetch(url, {
        method,
        headers,
        body: payload,
        signal: AbortSignal.timeout(timeoutMs ?? REQUEST_TIMEOUT_MS)
      });
    } catch (error) {
      if (!last) {
        await env.sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw new Error(`${where}: no answer (${error instanceof Error ? error.message : error}).`);
    }
    if ((response.status === 429 || response.status >= 500) && !last) {
      await env.sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    const text = await response.text();
    if (response.status === 404 && notFound === "null") return null;
    if (!response.ok) throw new Error(`${where}: HTTP ${response.status}, ${failureText(text)}`);
    if (text.trim() === "") return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${where}: an answer that is not JSON.`);
    }
  }
}

// --- Keys and tokens --------------------------------------------------------------------------

/** A JWT signed with `key`: RS256 (RSA) or ES256 (P-256, its signature as JOSE writes it). */
function signJwt(header, claims, key) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${encode(header)}.${encode(claims)}`;
  const data = Buffer.from(input);
  const signature =
    header.alg === "ES256"
      ? crypto.sign("sha256", data, { key, dsaEncoding: "ieee-p1363" })
      : crypto.sign("sha256", data, key);
  return `${input}.${signature.toString("base64url")}`;
}

/** The service account of a Google Cloud JSON key: its email and RSA private key. */
function readGoogleKey(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: not a JSON key.");
  }
  if (json?.type !== "service_account" || typeof json.client_email !== "string") {
    throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: not a service account's key.");
  }
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(String(json.private_key));
  } catch {
    throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: its private key cannot be read.");
  }
  if (privateKey.asymmetricKeyType !== "rsa") {
    throw new Error("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: its private key is not an RSA key.");
  }
  return { clientEmail: json.client_email, privateKey };
}

/** An App Store Connect API key: its P-256 private key (.p8), key ID and issuer ID. */
function readAppleKey(text, keyId, issuerId) {
  if (!/^[A-Z0-9]{10}$/.test(String(keyId))) {
    throw new Error("APP_STORE_CONNECT_API_KEY_ID: expected the key's 10-character ID.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(issuerId))) {
    throw new Error("APP_STORE_CONNECT_API_ISSUER_ID: expected the team's issuer ID (a UUID).");
  }
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(text);
  } catch {
    throw new Error("APP_STORE_CONNECT_API_PRIVATE_KEY: its private key cannot be read.");
  }
  if (
    privateKey.asymmetricKeyType !== "ec" ||
    privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  ) {
    throw new Error("APP_STORE_CONNECT_API_PRIVATE_KEY: not an App Store Connect key (P-256).");
  }
  return { keyId, issuerId, privateKey };
}

/** A Google access token for the Play Developer API (OAuth 2.0 JWT bearer grant, valid 1 hour). */
async function googleAccessToken(env, key) {
  const issuedAt = Math.floor(env.now() / 1000);
  const assertion = signJwt(
    { alg: "RS256", typ: "JWT" },
    {
      iss: key.clientEmail,
      scope: GOOGLE_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: issuedAt,
      exp: issuedAt + 3600
    },
    key.privateKey
  );
  const answer = await call(env, {
    method: "POST",
    url: GOOGLE_TOKEN_URL,
    form: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion },
    retry: true
  });
  if (typeof answer.access_token !== "string" || answer.access_token === "") {
    throw new Error("Google's token endpoint gave no access token.");
  }
  return answer.access_token;
}

/** An App Store Connect API token, issued now. */
function appleToken(env, key) {
  const issuedAt = Math.floor(env.now() / 1000);
  return signJwt(
    { alg: "ES256", kid: key.keyId, typ: "JWT" },
    {
      iss: key.issuerId,
      iat: issuedAt,
      exp: issuedAt + APPLE_TOKEN_LIFETIME_S,
      aud: "appstoreconnect-v1"
    },
    key.privateKey
  );
}

// --- The "What's new" -------------------------------------------------------------------------

/**
 * `store`'s notes of `version` (by note language), written by Claude from the version's release
 * notes `releaseNotes` (by language) and checked: an answer that fails the checks is asked again
 * once, with its faults. Writes them to the log. Throws when no answer passes.
 */
async function draftStoreNotes(env, { store, version, releaseNotes }) {
  let faults = [];
  for (let attempt = 1; attempt <= STORE_NOTES_ATTEMPTS; attempt++) {
    const message = await call(env, {
      method: "POST",
      url: CLAUDE_API,
      retry: true,
      timeoutMs: CLAUDE_TIMEOUT_MS,
      headers: {
        "x-api-key": env.claude.apiKey,
        "anthropic-version": CLAUDE_API_VERSION,
        "anthropic-beta": CLAUDE_BETA
      },
      body: storeNotesRequest({
        store,
        version,
        notes: releaseNotes,
        model: env.claude.model,
        faults
      })
    });
    const answer = readStoreNotesAnswer(store, message);
    if (answer.notes) {
      env.log(`What's new on ${STORES[store].name}, version ${version}:`);
      for (const [language, text] of Object.entries(answer.notes)) {
        env.log(`--- ${language}\n${text}`);
      }
      return answer.notes;
    }
    faults = answer.faults;
    env.log(`What's new, answer ${attempt} refused: ${faults.join("; ")}.`);
  }
  throw new Error(
    `What's new on ${STORES[store].name}: no answer within its rules after ` +
      `${STORE_NOTES_ATTEMPTS} tries (${faults.join("; ")}).`
  );
}

// --- Google Play ------------------------------------------------------------------------------

/**
 * The release notes of a Google Play release: `notes` (by note language) in each language of the
 * store listing that the notes have. Google Play shows a listing language without notes the
 * default language's.
 */
function googlePlayReleaseNotes(listings, notes) {
  const releaseNotes = [];
  for (const { language } of listings) {
    const noteLanguage = noteLanguageOf(language);
    if (noteLanguage) releaseNotes.push({ language, text: notes[noteLanguage] });
  }
  if (releaseNotes.length === 0) {
    throw new Error("Google Play: no language of the store listing has release notes.");
  }
  return releaseNotes;
}

/**
 * Releases `versionCode` to every user of Google Play's production track, with `notes`, and sends
 * it for review. "unchanged" when it already is the track's completed release.
 */
async function releaseOnGooglePlay(env, { version, versionCode, notes }) {
  const token = await googleAccessToken(env, env.googleKey);
  const auth = async () => token;
  const edits = `${GOOGLE_API}/applications/${PACKAGE_NAME}/edits`;
  const edit = await call(env, { method: "POST", url: edits, token: auth, body: {} });
  if (typeof edit.id !== "string" || edit.id === "") throw new Error("Google Play: no edit id.");
  const editUrl = `${edits}/${encodeURIComponent(edit.id)}`;
  let committed = false;
  try {
    const { bundles = [] } = await call(env, {
      method: "GET",
      url: `${editUrl}/bundles`,
      token: auth
    });
    if (!bundles.some((bundle) => String(bundle.versionCode) === versionCode)) {
      throw new Error(`Google Play: no app bundle of versionCode ${versionCode} was uploaded.`);
    }
    const { listings = [] } = await call(env, {
      method: "GET",
      url: `${editUrl}/listings`,
      token: auth
    });
    const releaseNotes = googlePlayReleaseNotes(listings, notes);

    const track = await call(env, {
      method: "GET",
      url: `${editUrl}/tracks/production`,
      token: auth
    });
    const releases = Array.isArray(track.releases) ? track.releases : [];
    const codesOf = (release) =>
      (Array.isArray(release.versionCodes) ? release.versionCodes : [])
        .map(String)
        .filter((code) => /^\d+$/.test(code));
    const newer = releases.flatMap(codesOf).filter((code) => BigInt(code) > BigInt(versionCode));
    if (newer.length > 0) {
      throw new Error(
        `Google Play: production already has versionCode ${newer.join(", ")}, newer than ` +
          `${versionCode}.`
      );
    }
    const ours = releases.find((release) => codesOf(release).includes(versionCode));
    if (ours?.status === "completed") {
      env.log(`Google Play: ${version} (${versionCode}) already is production's release.`);
      return "unchanged";
    }
    if (ours?.status === "halted") {
      throw new Error(
        `Google Play: the production release of ${versionCode} was halted in the Play Console; ` +
          "it is left as it is."
      );
    }

    await call(env, {
      method: "PUT",
      url: `${editUrl}/tracks/production`,
      token: auth,
      body: {
        track: "production",
        releases: [{ versionCodes: [versionCode], status: "completed", releaseNotes }]
      }
    });
    await call(env, {
      method: "POST",
      url: `${editUrl}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`,
      token: auth
    });
    committed = true;
    env.log(
      `Google Play: ${version} (${versionCode}) sent for review, for every user once approved ` +
        `(release notes: ${releaseNotes.map((note) => note.language).join(", ")}).`
    );
    return "submitted";
  } finally {
    // An edit left open changes nothing and expires; deleted when it was not committed.
    if (!committed) {
      await call(env, { method: "DELETE", url: editUrl, token: auth }).catch(() => undefined);
    }
  }
}

// --- App Store --------------------------------------------------------------------------------

/** The App Store Connect build of `version` (`buildNumber`), once Apple has processed it. */
async function processedBuild(env, appId, auth, { version, buildNumber }) {
  const url = new URL(`${APPLE_API}/v1/builds`);
  url.searchParams.set("filter[app]", appId);
  url.searchParams.set("filter[version]", buildNumber);
  url.searchParams.set("filter[preReleaseVersion.version]", version);
  url.searchParams.set("filter[preReleaseVersion.platform]", "IOS");
  url.searchParams.set("limit", "2");
  const deadline = env.now() + BUILD_PROCESSING_TIMEOUT_MS;
  for (;;) {
    const { data = [] } = await call(env, { method: "GET", url: url.href, token: auth });
    const build = data[0];
    const state = build?.attributes?.processingState;
    if (data.length > 1) throw new Error(`App Store: several builds ${version} (${buildNumber}).`);
    if (state === "VALID") {
      if (build.attributes.expired) throw new Error(`App Store: build ${buildNumber} expired.`);
      return build;
    }
    if (state === "FAILED" || state === "INVALID") {
      throw new Error(`App Store: Apple refused build ${buildNumber} (${state}).`);
    }
    if (env.now() >= deadline) {
      throw new Error(
        `App Store: build ${buildNumber} still not processed (${state ?? "not listed yet"}) after ` +
          `${BUILD_PROCESSING_TIMEOUT_MS / 60_000} minutes; run this job again later.`
      );
    }
    env.log(`App Store: build ${buildNumber} ${state ?? "not listed yet"}, waiting for Apple.`);
    await env.sleep(BUILD_PROCESSING_POLL_MS);
  }
}

/** The id of the build of the App Store version `versionId`, or null. */
async function versionBuildId(env, auth, versionId) {
  const answer = await call(env, {
    method: "GET",
    url: `${APPLE_API}/v1/appStoreVersions/${versionId}/build`,
    token: auth,
    notFound: "null"
  });
  return answer?.data?.id ?? null;
}

/**
 * Prepares the App Store version of `version` with `buildNumber`'s build and `notes`, released as
 * soon as App Review approves it, and submits it for review. "unchanged" when it already was.
 */
async function releaseOnAppStore(env, { version, buildNumber, notes, appId }) {
  const auth = async () => appleToken(env, env.appleKey);
  const build = await processedBuild(env, appId, auth, { version, buildNumber });

  // The App Store version: the one of this version string, else a new one.
  const versionsUrl = new URL(`${APPLE_API}/v1/apps/${appId}/appStoreVersions`);
  versionsUrl.searchParams.set("filter[platform]", "IOS");
  versionsUrl.searchParams.set("filter[versionString]", version);
  const { data: versions = [] } = await call(env, {
    method: "GET",
    url: versionsUrl.href,
    token: auth
  });
  let appVersion = versions.find((item) => item.attributes?.versionString === version);
  if (!appVersion) {
    ({ data: appVersion } = await call(env, {
      method: "POST",
      url: `${APPLE_API}/v1/appStoreVersions`,
      token: auth,
      body: {
        data: {
          type: "appStoreVersions",
          attributes: { platform: "IOS", versionString: version, releaseType: "AFTER_APPROVAL" },
          relationships: {
            app: { data: { type: "apps", id: appId } },
            build: { data: { type: "builds", id: build.id } }
          }
        }
      }
    }));
    env.log(`App Store: version ${version} created.`);
  }
  const state = appVersion.attributes?.appVersionState;
  if (APPLE_SUBMITTED_STATES.has(state)) {
    const buildId = await versionBuildId(env, auth, appVersion.id);
    if (buildId !== build.id) {
      throw new Error(
        `App Store: version ${version} was sent for review (${state}) with another build.`
      );
    }
    env.log(`App Store: version ${version} (${buildNumber}) already sent for review (${state}).`);
    return "unchanged";
  }
  if (!APPLE_EDITABLE_STATES.has(state)) {
    throw new Error(
      `App Store: version ${version} is ${state}; App Review's answer is in App Store Connect.`
    );
  }

  // Its "What's New", in every localization: checked before any is changed.
  const { data: localizations = [] } = await call(env, {
    method: "GET",
    url: `${APPLE_API}/v1/appStoreVersions/${appVersion.id}/appStoreVersionLocalizations?limit=200`,
    token: auth
  });
  if (localizations.length === 0) throw new Error(`App Store: version ${version} has no locale.`);
  const without = localizations
    .map((localization) => localization.attributes?.locale)
    .filter((locale) => !noteLanguageOf(locale));
  if (without.length > 0) {
    throw new Error(`App Store: no notes for the locale(s) ${without.join(", ")}.`);
  }

  // Its build, and its release as soon as it is approved.
  await call(env, {
    method: "PATCH",
    url: `${APPLE_API}/v1/appStoreVersions/${appVersion.id}`,
    token: auth,
    body: {
      data: {
        type: "appStoreVersions",
        id: appVersion.id,
        attributes: { releaseType: "AFTER_APPROVAL" },
        relationships: { build: { data: { type: "builds", id: build.id } } }
      }
    }
  });
  // Every user at once: no phased release.
  const phased = await call(env, {
    method: "GET",
    url: `${APPLE_API}/v1/appStoreVersions/${appVersion.id}/appStoreVersionPhasedRelease`,
    token: auth,
    notFound: "null"
  });
  if (phased?.data) {
    if (phased.data.attributes?.phasedReleaseState !== "INACTIVE") {
      throw new Error(
        `App Store: version ${version}'s phased release is ` +
          `${phased.data.attributes?.phasedReleaseState}.`
      );
    }
    // Not found: already deleted, by an earlier try whose answer was lost.
    await call(env, {
      method: "DELETE",
      url: `${APPLE_API}/v1/appStoreVersionPhasedReleases/${phased.data.id}`,
      token: auth,
      notFound: "null"
    });
  }
  for (const localization of localizations) {
    const text = notes[noteLanguageOf(localization.attributes.locale)];
    if (localization.attributes.whatsNew === text) continue;
    await call(env, {
      method: "PATCH",
      url: `${APPLE_API}/v1/appStoreVersionLocalizations/${localization.id}`,
      token: auth,
      body: {
        data: {
          type: "appStoreVersionLocalizations",
          id: localization.id,
          attributes: { whatsNew: text }
        }
      }
    });
  }

  // The review submission: the open one of the app, else a new one, holding this version only.
  const submissionsUrl = new URL(`${APPLE_API}/v1/reviewSubmissions`);
  submissionsUrl.searchParams.set("filter[app]", appId);
  submissionsUrl.searchParams.set("filter[platform]", "IOS");
  submissionsUrl.searchParams.set("filter[state]", APPLE_OPEN_SUBMISSION_STATES.join(","));
  const { data: submissions = [] } = await call(env, {
    method: "GET",
    url: submissionsUrl.href,
    token: auth
  });
  const busy = submissions.find((item) => item.attributes?.state !== "READY_FOR_REVIEW");
  if (busy) {
    throw new Error(
      `App Store: a review submission is ${busy.attributes?.state}; App Store Connect has it.`
    );
  }
  let submission = submissions[0];
  if (!submission) {
    ({ data: submission } = await call(env, {
      method: "POST",
      url: `${APPLE_API}/v1/reviewSubmissions`,
      token: auth,
      body: {
        data: {
          type: "reviewSubmissions",
          attributes: { platform: "IOS" },
          relationships: { app: { data: { type: "apps", id: appId } } }
        }
      }
    }));
  }
  const { data: items = [] } = await call(env, {
    method: "GET",
    url: `${APPLE_API}/v1/reviewSubmissions/${submission.id}/items?include=appStoreVersion&limit=200`,
    token: auth
  });
  const kept = items.filter((item) => item.attributes?.state !== "REMOVED");
  const others = kept.filter(
    (item) => item.relationships?.appStoreVersion?.data?.id !== appVersion.id
  );
  if (others.length > 0) {
    throw new Error(
      "App Store: the review submission being prepared holds other items; App Store Connect has it."
    );
  }
  if (kept.length === 0) {
    await call(env, {
      method: "POST",
      url: `${APPLE_API}/v1/reviewSubmissionItems`,
      token: auth,
      body: {
        data: {
          type: "reviewSubmissionItems",
          relationships: {
            reviewSubmission: { data: { type: "reviewSubmissions", id: submission.id } },
            appStoreVersion: { data: { type: "appStoreVersions", id: appVersion.id } }
          }
        }
      }
    });
  }
  await call(env, {
    method: "PATCH",
    url: `${APPLE_API}/v1/reviewSubmissions/${submission.id}`,
    token: auth,
    body: {
      data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } }
    }
  });
  env.log(
    `App Store: version ${version} (${buildNumber}) sent for review, released once approved ` +
      `(What's New: ${localizations.map((localization) => localization.attributes.locale).join(", ")}).`
  );
  return "submitted";
}

// --- Command line -----------------------------------------------------------------------------

/** A key file named by an environment variable: its text. */
function readKeyFile(variable, environment) {
  const file = environment[variable];
  if (!file) throw new Error(`${variable} is not set.`);
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    throw new Error(`${variable}: its file cannot be read.`);
  }
}

/**
 * The Claude API key and model the job gives (ANTHROPIC_API_KEY, STORE_NOTES_MODEL), without the
 * blanks around them that a value pasted in the EAS dashboard can keep.
 */
function readClaudeConfig(environment) {
  const apiKey = (environment.ANTHROPIC_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set.");
  if (!/^[\x21-\x7e]+$/.test(apiKey)) throw new Error("ANTHROPIC_API_KEY: not an API key.");
  const model = (environment.STORE_NOTES_MODEL ?? "").trim();
  if (!model) throw new Error("STORE_NOTES_MODEL is not set.");
  if (!MODEL_ID.test(model)) throw new Error(`STORE_NOTES_MODEL: "${model}" is not a model id.`);
  return { apiKey, model };
}

/**
 * Runs the command line `args` (store, version, build number). Everything the job gives is
 * checked before any request; then the notes, before any request to the store.
 */
async function main(
  args,
  environment = process.env,
  fetchImpl = globalThis.fetch,
  notesDir = undefined
) {
  const [store, version, buildNumber] = args;
  if (args.length !== 3 || (store !== "google-play" && store !== "app-store")) {
    throw new Error("Usage: store-release.js google-play|app-store <version> <build number>");
  }
  const packageJson = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
  checkRelease(version, buildNumber, packageJson.version);
  const releaseNotes = readReleaseNotes(notesDir)[version];
  if (!releaseNotes) throw new Error(`release-notes/${version}: missing.`);
  const env = {
    fetch: fetchImpl,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    log: (line) => console.log(line),
    claude: readClaudeConfig(environment)
  };
  if (store === "google-play") {
    env.googleKey = readGoogleKey(readKeyFile("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY", environment));
  } else {
    env.appleKey = readAppleKey(
      readKeyFile("APP_STORE_CONNECT_API_PRIVATE_KEY", environment),
      environment.APP_STORE_CONNECT_API_KEY_ID,
      environment.APP_STORE_CONNECT_API_ISSUER_ID
    );
  }
  // A version without valid notes reaches no store.
  const notes = await draftStoreNotes(env, { store, version, releaseNotes });
  if (store === "google-play") {
    return releaseOnGooglePlay(env, { version, versionCode: buildNumber, notes });
  }
  return releaseOnAppStore(env, { version, buildNumber, notes, appId: appStoreAppId() });
}

module.exports = {
  APPLE_API,
  BUILD_PROCESSING_TIMEOUT_MS,
  CLAUDE_API,
  GOOGLE_API,
  GOOGLE_TOKEN_URL,
  PACKAGE_NAME,
  appStoreAppId,
  checkRelease,
  draftStoreNotes,
  main,
  readAppleKey,
  readGoogleKey,
  releaseOnAppStore,
  releaseOnGooglePlay
};

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
