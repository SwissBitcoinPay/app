import { act, render } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { AppState, Platform, Text } from "react-native";

import { LogRenderErrors } from "@/components/LogRenderErrors";
import { wipeDevice } from "@/features/settings/device-wipe";
import { logUnhandledRejections } from "@/lib/log/crashes";
import { PasskeyError, WalletError, type PasskeyErrorCode } from "@/lib/breez/errors";
import {
  describeError,
  MAX_TEXT_LENGTH,
  parseLogEntry,
  safeText,
  type LogEntry
} from "@/lib/log/entry";
import {
  APP_LOG_DIR_NAME,
  LOG_RETENTION_MS,
  MAX_LOG_BYTES,
  MAX_LOG_ENTRIES
} from "@/lib/log/journal";
import { appBuild, startAppLog } from "@/lib/log/lifecycle";
import {
  LOG_BURST,
  LOG_BURST_WINDOW_MS,
  OUTAGE_ENTRY_GAP_MS,
  logEvent,
  logFailure,
  logOutage,
  logStart,
  logWorking,
  readLog,
  resetLog
} from "@/lib/log/log";
import { fetchHourPoint } from "@/lib/rates/sources";

import type * as BreezFake from "../../jest/breez-sdk";
import { sparkSdkError } from "../../jest/breez-sdk-web";
import type * as FileSystemFake from "../../jest/expo-file-system";

/*
 * The app's journal (src/lib/log/): what it keeps of a failure, never a
 * value of the app's; on file as each entry comes, without reading it; bounded in size, in age and
 * in bursts; gone with "Log out"; the errors nothing caught.
 */

// Node's types are not loaded (tsconfig `types` only lists jest): only what the scan needs.
declare const __dirname: string;
const fs = jest.requireActual<{
  readdirSync(
    path: string,
    options: { withFileTypes: true }
  ): { name: string; isDirectory(): boolean }[];
  readFileSync(path: string, encoding: "utf8"): string;
}>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const breez = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");
const CACHE = "file:///data/user/0/ch.swissbitcoinpay.checkout.staging/cache";
const DIRECTORY = `${CACHE}/${APP_LOG_DIR_NAME}`;
const JOURNAL = `${DIRECTORY}/journal.jsonl`;
const HEADER = JSON.stringify({ log: "sattleme-app-log", version: 1 });

/** The journal's file, line by line. */
function fileLines(): string[] {
  return (fileSystem.files.get(JOURNAL) ?? "").split("\n");
}

/** A journal written by an earlier session: its header, then `lines`. */
function journalOnFile(lines: readonly string[]): void {
  new fileSystem.Directory(DIRECTORY).create({ intermediates: true, idempotent: true });
  fileSystem.files.set(JOURNAL, HEADER + lines.map((line) => `\n${line}`).join(""));
}

/** An entry as the journal writes it. */
function entryLine(event: string, at: number): string {
  const entry: LogEntry = { at, level: "info", event, error: null, build: null, skipped: 0 };
  return JSON.stringify(entry);
}

/** An event text without digits for each `n`: "Event ab". */
function eventNamed(n: number): string {
  let name = "";
  for (let rest = n; ; rest = Math.floor(rest / 26) - 1) {
    name = String.fromCharCode(97 + (rest % 26)) + name;
    if (rest < 26) break;
  }
  return `Event ${name}`;
}

// Values of the app that must never reach the journal (clearly fake ones).
const INVOICE =
  "lnbc15u1p3xnhl2pp5jptserfk3zk4qy42tlucycrfwxhydvlemu9pqr93tuzlv9cc7g3sdqsvfhkcap3xyhx7un8cqzpgxqzjcsp5f8c52y2stc300gl6s4xswtjpc37hrnnr3c9wvtgjfuvqmpm35evq9qyyssqy4lgd8tj637qcjp05rdpxxykjenthxftej7a2zzmwrmrl70fyj9hvj0rewhzj7jfyuwkwcg9g2jpwtk3wkjtwnkdks84hsnu8xps5vsq4gj5hs";
const ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const LEGACY_ADDRESS = "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2";
const KEY = "7f".repeat(32);
const ID = "c0ffee00c0ffee00c0ffee00c0ffee00";
const TOKEN = "eyJhbGciOiJIUzI1NiJ9AbCdEfGhIjKlMnOpQrStUvWxYz";
const SPARK_ADDRESS = "spark1pgssyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqcdef";

beforeEach(() => {
  fileSystem.resetFileSystem();
  resetLog();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("safeText", () => {
  it("keeps plain words, in the app's languages", () => {
    expect(safeText("Network request failed", "elsewhere")).toBe("Network request failed");
    expect(safeText("  No answer   in time ", "elsewhere")).toBe("No answer in time");
    expect(safeText("Aikakatkaisu: yritä myöhemmin uudelleen (välittäjä)", "elsewhere")).toBe(
      "Aikakatkaisu: yritä myöhemmin uudelleen (välittäjä)"
    );
    expect(safeText("Übertragung fehlgeschlagen", "elsewhere")).toBe("Übertragung fehlgeschlagen");
    expect(safeText("HTTP error from the relay", "elsewhere")).toBe("HTTP error from the relay");
    // The code's own texts may name a standard, a product.
    expect(safeText("Reading the LUD-21 answer failed", "code")).toBe(
      "Reading the LUD-21 answer failed"
    );
    expect(safeText("Opening the Breez SDK failed", "code")).toBe("Opening the Breez SDK failed");
  });

  it("leaves out whole a text that could hold a value of the app's", () => {
    for (const text of [
      `Invalid invoice ${INVOICE}`,
      `Cannot pay ${ADDRESS}`,
      `Cannot pay ${LEGACY_ADDRESS}`,
      `Bad key ${KEY}`,
      `Unknown sale ${ID}`,
      `Bearer ${TOKEN}`,
      "Mail to anna@example.com bounced",
      "No route to sattleme01@breez.tips",
      "Fetch https://breez.tips/lnurlp/sattleme01?amount=150000 failed",
      "Fetch breez.tips/lnurlp failed",
      'Unable to resolve host "relay.damus.io": No address associated with hostname',
      "getaddrinfo ENOTFOUND relay.bakery.example",
      "Cannot open mailto:anna",
      "Unknown member Alice Smith",
      "Smith Bakery LLC",
      "Token AbCdEf-GhIjKlMnOpQrStUv",
      "Not enough funds: 150000 sats",
      "Amount 12.50 CHF too low",
      "Amount 150 sats too low",
      "Expected 3 relays",
      '{"error":"internal"}',
      "a".repeat(25),
      "word ".repeat(50)
    ]) {
      expect([text, safeText(text, "elsewhere")]).toEqual([text, null]);
    }
    // The code's own texts: numbers of up to 3 digits, never more; never a host.
    expect(safeText("HTTP 404 from the relay", "code")).toBe("HTTP 404 from the relay");
    expect(safeText("Waited 1500 ms", "code")).toBeNull();
    expect(safeText("SoftKeyboard.showOnceFocused failed", "code")).toBeNull();
  });

  it("keeps only a text", () => {
    for (const value of [undefined, null, 42, {}, ["word"], ""]) {
      expect(safeText(value, "code")).toBeNull();
    }
  });

  it("passes every event text of the code: none is left out", () => {
    const events: string[] = [];
    const scan = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "__tests__") scan(path);
        } else if (/\.tsx?$/.test(entry.name)) {
          const source = fs.readFileSync(path, "utf8");
          const calls = /\blog(?:Failure|Event|Uncaught)\(\s*("(?:[^"\\]|\\.)*"|`[^`]*`)/g;
          for (const [, literal] of source.matchAll(calls)) {
            // A template's values are the code's own (an action, a currency): a word stands in.
            events.push(literal!.slice(1, -1).replace(/\$\{[^}]*\}/g, "value"));
          }
        }
      }
    };
    scan(join(__dirname, ".."));
    expect(events.length).toBeGreaterThan(150);
    for (const event of events) expect([event, safeText(event, "code")]).toEqual([event, event]);
  });
});

describe("describeError", () => {
  it("keeps an error's kind, its code and its message when plain", () => {
    class WalletError extends Error {
      readonly code = "requestFailed";
      constructor(message: string, options: { cause: unknown }) {
        super(message);
        this.name = "WalletError";
        this.cause = options.cause;
      }
    }
    const sdk = Object.assign(new Error(`Invoice expired: ${INVOICE}`), {
      name: "SdkError",
      tag: "Generic"
    });
    expect(describeError(new WalletError("The wallet refused", { cause: sdk }))).toEqual({
      kind: "WalletError",
      code: "requestFailed",
      message: "The wallet refused",
      cause: { kind: "SdkError", code: "Generic", message: null, cause: null }
    });
    expect(describeError(new TypeError("Network request failed"))).toEqual({
      kind: "TypeError",
      code: null,
      message: "Network request failed",
      cause: null
    });
    expect(
      describeError({ name: "AbortError", message: "The operation was aborted" })
    ).toMatchObject({ kind: "AbortError", message: "The operation was aborted" });
  });

  it("keeps no code nor kind that could be a value", () => {
    const withCode = (code: unknown) => describeError(Object.assign(new Error("x"), { code }));
    expect(withCode(ID)?.code).toBeNull();
    expect(withCode(150000)?.code).toBeNull();
    expect(withCode("relay.bakery.example")?.code).toBeNull();
    expect(withCode(404)?.code).toBe("404");
    expect(describeError(Object.assign(new Error("x"), { name: KEY }))?.kind).toBe("Error");
  });

  it("keeps no message at all of an error that may repeat what someone typed", () => {
    const typed = new Error("Invalid input", { cause: new Error("Not a lightning address") });
    expect(describeError(typed, false)).toEqual({
      kind: "Error",
      code: null,
      message: null,
      cause: { kind: "Error", code: null, message: null, cause: null }
    });
  });

  it("describes what is thrown that is no error, and nothing for nothing", () => {
    expect(describeError("Timed out")).toEqual({
      kind: "string",
      code: null,
      message: "Timed out",
      cause: null
    });
    expect(describeError(ADDRESS)).toMatchObject({ kind: "string", message: null });
    expect(describeError(42)).toEqual({ kind: "number", code: null, message: null, cause: null });
    expect(describeError(undefined)).toBeNull();
    expect(describeError(null)).toBeNull();
  });

  it("follows causes a few levels down, never further", () => {
    let error: unknown = new Error("Root");
    for (let level = 0; level < 10; level += 1) error = new Error("Above", { cause: error });
    let described = describeError(error);
    let depth = 0;
    while (described?.cause) {
      described = described.cause;
      depth += 1;
    }
    expect(depth).toBe(3);
  });
});

describe("describeError, of the source of the rates", () => {
  const HOUR = 1_791_043_200;
  const ok = (json: () => Promise<unknown>) => ({ ok: true, status: 200, json }) as Response;

  /** What the journal keeps of a read of the rate that `answer` fails. */
  async function failureOf(answer: (init: RequestInit) => Promise<Response>, timeoutMs?: number) {
    const fetchImpl = ((_url: string, init: RequestInit) => answer(init)) as typeof fetch;
    const error: unknown = await fetchHourPoint("EUR", HOUR, HOUR + 400, {
      fetchImpl,
      timeoutMs
    }).catch((caught: unknown) => caught);
    const described = describeError(error);
    expect(JSON.stringify(described)).not.toMatch(/https?:|coingecko/i);
    // Kept as it is when the journal is read again.
    const entry = {
      at: 1,
      level: "warning",
      event: "Rate of EUR unavailable",
      error: described,
      build: null,
      skipped: 0
    };
    expect(parseLogEntry(entry)).toEqual(entry);
    return described;
  }

  const failed = (cause: unknown) => ({
    kind: "RateSourceError",
    code: "network",
    message: "Reading the rate source failed",
    cause
  });

  it("tells an HTTP refusal, with its status", async () => {
    expect(await failureOf(async () => new Response("{}", { status: 429 }))).toEqual(
      failed({ kind: "HttpStatusError", code: "429", message: null, cause: null })
    );
  });

  it("tells a request that ran out of time", async () => {
    const hanging = (init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
      });
    expect(await failureOf(hanging, 10)).toEqual(
      failed({
        kind: "TimeoutError",
        code: null,
        message: "No answer in time",
        cause: { kind: "Error", code: null, message: "Aborted", cause: null }
      })
    );
  });

  it("tells no connection, whose text is the system's (expo/fetch)", async () => {
    const lost = new Error("fetch failed: The network connection was lost.");
    expect(await failureOf(() => Promise.reject(lost))).toEqual(
      failed({ kind: "Error", code: null, message: null, cause: null })
    );
  });

  it("tells an answer that cannot be read, or without prices", async () => {
    const page = ok(async () => JSON.parse("<html>") as unknown);
    expect(await failureOf(async () => page)).toMatchObject(failed({ kind: "SyntaxError" }));
    expect(await failureOf(async () => ok(async () => ({ error: "nope" })))).toEqual({
      kind: "RateSourceError",
      code: "invalidResponse",
      message: "The rate source gave no prices",
      cause: null
    });
  });
});

describe("describeError, of the Breez SDK", () => {
  /** A SparkError as the native bindings throw it, its text in `inner[0]`. */
  const native = (text: string) => breez.sdkError("SparkError", [text]);
  /** tonic's Status (0.12.3), as the Spark operators' refusals end the SDK's text. */
  const status = (code: string, message: string, metadata = "{}") =>
    `status: ${code}, message: "${message}", details: [], metadata: MetadataMap { headers: ${metadata} }`;
  const LOCKED = `Service error: request error: ${status(
    "FailedPrecondition",
    "leaf is locked",
    '{"content-type": "application/grpc"}'
  )}`;
  const grpc = (code: string, message: string | null) => ({
    kind: "GrpcStatus",
    code,
    message,
    cause: null
  });

  /** What the journal keeps of a SparkError of `text`, and the same of the web build's. */
  function described(text: string, messages = true) {
    const ofNative = describeError(native(text), messages);
    expect(describeError(sparkSdkError(text), messages)).toEqual(ofNative);
    return ofNative;
  }

  it("reads the SDK's text, not its message, and keeps its kind and its code", () => {
    const error = native("Tree service error: insufficient funds");
    expect(error).toMatchObject({ name: "Error", message: "SdkError.SparkError" });
    expect(describeError(error)).toEqual({
      kind: "Error",
      code: "SparkError",
      message: "Tree service error: insufficient funds",
      cause: null
    });
    // Any variant of one text.
    expect(describeError(breez.sdkError("NetworkError", ["Request timed out"]))).toEqual({
      kind: "Error",
      code: "NetworkError",
      message: "Request timed out",
      cause: null
    });
  });

  it("keeps the start of its chain, up to its first part that is not plain words", () => {
    for (const [text, message] of [
      ["Tree service error: insufficient funds", "Tree service error: insufficient funds"],
      ["Service error: Max retries exceeded", "Service error: max retries exceeded"],
      [
        "Operator RPC error: Transport error: error trying to connect: tcp connect error: Connection refused (os error 111)",
        "Operator RPC error: transport error: error trying to connect: tcp connect error"
      ],
      [
        "SSP error: graphql error: Something went wrong",
        "SSP error: graphql error: something went wrong"
      ],
      [`Validation error: Invalid address: ${SPARK_ADDRESS}`, "Validation error: invalid address"],
      // Nothing after a part left out, even plain words.
      [`Invalid invoice: ${INVOICE}: Expired`, "Invalid invoice"],
      ["Validation error: Invalid address: ", "Validation error: invalid address"],
      [INVOICE, null],
      [ADDRESS, null],
      [SPARK_ADDRESS, null],
      [ID, null],
      ["", null]
    ] as const) {
      expect([text, described(text)]).toEqual([
        text,
        { kind: "Error", code: "SparkError", message, cause: null }
      ]);
    }
  });

  it("keeps only a chain that reads back as plain words, MAX_TEXT_LENGTH at most", () => {
    const long = Array.from({ length: 20 }, () => "Service error").join(": ");
    const kept = described(long)?.message ?? "";
    expect(kept.length).toBeLessThanOrEqual(MAX_TEXT_LENGTH);
    expect(kept.startsWith("Service error: service error")).toBe(true);
    expect(safeText(kept, "elsewhere")).toBe(kept);
    // Each part is checked as a text of its own: a name inside it leaves it out.
    expect(described("Lnurl error: Unknown user Alice")?.message).toBe("Lnurl error");
  });

  it("keeps the code of the operators' refusal, and its message when plain words", () => {
    expect(described(LOCKED)).toEqual({
      kind: "Error",
      code: "SparkError",
      message: "Service error: request error",
      cause: grpc("FailedPrecondition", "leaf is locked")
    });
    expect(
      described(
        `Service error: request error: ${status(
          "FailedPrecondition",
          "transfer 0195c2f4-7a1b-7cc3-8f6e-2b9d4e1a6c77 not found"
        )}`
      )
    ).toEqual({
      kind: "Error",
      code: "SparkError",
      message: "Service error: request error",
      cause: grpc("FailedPrecondition", null)
    });
    expect(
      described(
        `Tree service error: Service error: service connection error: Connection error: ${status("Unavailable", "")}`
      )
    ).toEqual({
      kind: "Error",
      code: "SparkError",
      message: "Tree service error: service error: service connection error: connection error",
      cause: grpc("Unavailable", null)
    });
    expect(described(status("Internal", "boom"))).toEqual({
      kind: "Error",
      code: "SparkError",
      message: null,
      cause: grpc("Internal", "boom")
    });
  });

  it("reads the first status only, of a code of gRPC's, and no message with an escape", () => {
    expect(described(`Service error: ${status("Aborted", 'say \\"no\\"')}`)?.cause).toEqual(
      grpc("Aborted", null)
    );
    expect(
      described(`Service error: ${status("Internal", "first")}: ${status("Aborted", "second")}`)
        ?.cause
    ).toEqual(grpc("Internal", "first"));
    // A status after ": " or at the start only, not inside a part.
    expect(described(`Bad status: ${status("Internal", "boom")}`)).toMatchObject({
      message: "Bad status",
      cause: grpc("Internal", "boom")
    });
    expect(described(`Wrong status: Internal, message: "boom"`)?.cause).toBeNull();
    // A code that is not gRPC's: no status, the whole text read as a chain.
    expect(described(`Service error: ${status("Exploded", "boom")}`)).toEqual({
      kind: "Error",
      code: "SparkError",
      message: 'Service error: status: exploded, message: "boom", details',
      cause: null
    });
  });

  it("never keeps a value of the app's, in its chain nor in the operators' message", () => {
    for (const value of [INVOICE, ADDRESS, LEGACY_ADDRESS, SPARK_ADDRESS, KEY, ID, TOKEN]) {
      for (const text of [
        `Service error: Invalid request ${value}: Retry later`,
        `Service error: ${value}: Retry later`,
        `Service error: request error: ${status("NotFound", `no leaf ${value}`)}`,
        `Service error: ${value}: ${status("NotFound", value)}`
      ]) {
        const kept = JSON.stringify(described(text));
        expect([text, kept.includes(value)]).toEqual([text, false]);
      }
    }
  });

  it("keeps no text at all without messages, but each kind and code", () => {
    expect(described(LOCKED, false)).toEqual({
      kind: "Error",
      code: "SparkError",
      message: null,
      cause: grpc("FailedPrecondition", null)
    });
    expect(described("Tree service error: insufficient funds", false)).toEqual({
      kind: "Error",
      code: "SparkError",
      message: null,
      cause: null
    });
  });

  it("counts the operators' status as a level of causes", () => {
    let error: unknown = native(LOCKED);
    for (let level = 0; level < 2; level += 1) error = new Error("Above", { cause: error });
    expect(describeError(error)?.cause?.cause?.cause).toEqual(
      grpc("FailedPrecondition", "leaf is locked")
    );
    error = new Error("Above", { cause: error });
    expect(describeError(error)?.cause?.cause?.cause).toMatchObject({
      code: "SparkError",
      cause: null
    });
  });

  it("describes as before what holds no text of the SDK", () => {
    // A variant with fields, an `inner` of no text, an error that reads one but has no `tag`.
    expect(
      describeError(breez.sdkError("InsufficientFunds", { tokenIdentifier: undefined }))
    ).toEqual({ kind: "Error", code: "InsufficientFunds", message: null, cause: null });
    // A variant that wraps another error of the SDK: that one as its cause, nothing more.
    const prf = new breez.PasskeyError.Prf(new breez.PrfProviderError.UserCancelled());
    expect(describeError(prf)).toEqual({
      kind: "Error",
      code: "Prf",
      message: null,
      cause: { kind: "Error", code: "UserCancelled", message: null, cause: null }
    });
    expect(describeError(breez.sdkError("Generic", [42]))).toMatchObject({ message: null });
    expect(
      describeError(Object.assign(new Error("Request timed out"), { inner: ["Alice"] }))
    ).toMatchObject({ code: null, message: "Request timed out" });
    // A web error that has a code of its own, or a tag: not the SDK's SparkError.
    expect(
      describeError(Object.assign(sparkSdkError("Service error"), { code: "ERR_NETWORK" }))
    ).toMatchObject({ code: "ERR_NETWORK", message: null });
    // Never throws for an `inner` that does.
    const throwing = Object.defineProperty(new Error("Request timed out"), "inner", {
      get() {
        throw new Error("No");
      }
    });
    Object.assign(throwing, { tag: "SparkError" });
    expect(describeError(throwing)).toMatchObject({
      code: "SparkError",
      message: "Request timed out"
    });
    const revoked = Proxy.revocable([], {});
    revoked.revoke();
    expect(
      describeError(Object.assign(new Error("x"), { tag: "SparkError", inner: revoked.proxy }))
    ).toMatchObject({ code: "SparkError" });
  });

  it("writes what the journal reads back as it is", () => {
    const texts = [
      "Tree service error: insufficient funds",
      "Service error: Max retries exceeded",
      "Operator RPC error: Transport error: error trying to connect: tcp connect error: Connection refused (os error 111)",
      "SSP error: graphql error: Something went wrong",
      `Validation error: Invalid address: ${SPARK_ADDRESS}`,
      INVOICE,
      LOCKED,
      `Tree service error: Service error: service connection error: Connection error: ${status("Unavailable", "")}`,
      status("Internal", "boom")
    ];
    for (const text of texts) {
      for (const messages of [true, false]) {
        const entry: LogEntry = {
          at: 1_760_000_000_000,
          level: "warning",
          event: "Sending the payment failed",
          error: describeError(native(text), messages),
          build: null,
          skipped: 0
        };
        expect(parseLogEntry(JSON.parse(JSON.stringify(entry)))).toEqual(entry);
      }
    }
  });

  it("is in the journal of a failed send, below the WalletError", () => {
    logFailure(
      "Sending the payment failed",
      new WalletError("requestFailed", "Could not send the payment", { cause: native(LOCKED) })
    );
    expect(readLog().entries.at(-1)?.error).toEqual({
      kind: "WalletError",
      code: "requestFailed",
      message: "Could not send the payment",
      cause: {
        kind: "Error",
        code: "SparkError",
        message: "Service error: request error",
        cause: grpc("FailedPrecondition", "leaf is locked")
      }
    });
  });
});

describe("describeError, of a passkey", () => {
  type ProviderError = ConstructorParameters<typeof breez.PasskeyError.Prf>[0];
  /** PasskeyError.Prf, as Rust throws it for an error of the app's provider (prf-provider.ts). */
  const prf = (inner: ProviderError) => new breez.PasskeyError.Prf(inner);
  /**
   * A failure of Credential Manager that the SDK's Android module leaves unclassified, as the
   * provider hands it on: PrfProviderError.Generic of its text.
   */
  const android = (text: string) => prf(new breez.PrfProviderError.Generic(text));
  const NOT_ALLOWED =
    "androidx.credentials.TYPE_GET_PUBLIC_KEY_CREDENTIAL_DOM_EXCEPTION/androidx.credentials.TYPE_NOT_ALLOWED_ERROR";
  const credentialManager = (code: string | null, message: string | null) => ({
    kind: "CredentialManager",
    code,
    message,
    cause: null
  });
  /** What the journal keeps below PasskeyError.Prf and Generic: Credential Manager's type. */
  const typeOf = (text: string, messages = true) =>
    describeError(android(text), messages)?.cause?.cause;

  it("describes the error PasskeyError.Prf wraps as its cause: its variant, its text", () => {
    expect(describeError(prf(new breez.PrfProviderError.UserCancelled()))).toEqual({
      kind: "Error",
      code: "Prf",
      message: null,
      cause: { kind: "Error", code: "UserCancelled", message: null, cause: null }
    });
    for (const [text, message] of [
      ["no results", "no results"],
      ["empty result", "empty result"],
      ["No credential response", "No credential response"],
      ["No current activity available", "No current activity available"],
      [`Unknown credential ${ID}`, null],
      [ADDRESS, null]
    ] as const) {
      expect([text, describeError(android(text))?.cause]).toEqual([
        text,
        { kind: "Error", code: "Generic", message, cause: null }
      ]);
    }
    expect(
      describeError(prf(new breez.PrfProviderError.AuthenticationFailed("No credential response")))
        ?.cause
    ).toEqual({
      kind: "Error",
      code: "AuthenticationFailed",
      message: "No credential response",
      cause: null
    });
    // Without messages: each kind and code.
    expect(describeError(android("no results"), false)).toEqual({
      kind: "Error",
      code: "Prf",
      message: null,
      cause: { kind: "Error", code: "Generic", message: null, cause: null }
    });
  });

  it("keeps an error's own cause, and follows only what an error of the SDK wraps", () => {
    const cancelled = new breez.PrfProviderError.UserCancelled();
    // A cause of its own comes first.
    expect(
      describeError(
        Object.assign(new Error("x"), {
          tag: "Prf",
          inner: [cancelled],
          cause: new TypeError("Network request failed")
        })
      )?.cause
    ).toMatchObject({ kind: "TypeError", message: "Network request failed" });
    // No `tag` of its own, or a wrapped value without a `tag` that is a name: nothing below.
    for (const error of [
      Object.assign(new Error("Request timed out"), { inner: [cancelled] }),
      Object.assign(new Error("x"), { tag: "Prf", inner: [{ tag: KEY }] }),
      Object.assign(new Error("x"), { tag: "Prf", inner: [{ message: "Request timed out" }] }),
      Object.assign(new Error("x"), { tag: "Prf", inner: { 0: cancelled } })
    ]) {
      expect(describeError(error)?.cause).toBeNull();
    }
  });

  it("reads the type of a failure of Credential Manager on Android, as a code", () => {
    expect(describeError(android(`${NOT_ALLOWED}: The request is not allowed`))?.cause).toEqual({
      kind: "Error",
      code: "Generic",
      message: null,
      cause: credentialManager("NOT_ALLOWED_ERROR", "The request is not allowed")
    });
    for (const [type, code] of [
      ["android.credentials.GetCredentialException.TYPE_UNKNOWN", "UNKNOWN"],
      ["android.credentials.GetCredentialException.TYPE_INTERRUPTED", "INTERRUPTED"],
      ["android.credentials.CreateCredentialException.TYPE_NO_CREATE_OPTIONS", "NO_CREATE_OPTIONS"],
      [NOT_ALLOWED, "NOT_ALLOWED_ERROR"],
      [
        "androidx.credentials.TYPE_CREATE_PUBLIC_KEY_CREDENTIAL_DOM_EXCEPTION/androidx.credentials.TYPE_NOT_SUPPORTED_ERROR",
        "NOT_SUPPORTED_ERROR"
      ],
      [
        "androidx.credentials.TYPE_GET_CREDENTIAL_PROVIDER_CONFIGURATION_EXCEPTION",
        "GET_CREDENTIAL_PROVIDER_CONFIGURATION"
      ],
      // 40 characters: the longest code kept.
      [
        "androidx.credentials.TYPE_CREATE_CREDENTIAL_PROVIDER_CONFIGURATION_EXCEPTION",
        "CREATE_CREDENTIAL_PROVIDER_CONFIGURATION"
      ],
      [
        "androidx.credentials.TYPE_GET_CREDENTIAL_UNSUPPORTED_EXCEPTION",
        "GET_CREDENTIAL_UNSUPPORTED"
      ]
    ] as const) {
      expect([type, typeOf(`${type}: Unknown error`)]).toEqual([
        type,
        credentialManager(code, "Unknown error")
      ]);
    }
    expect("CREATE_CREDENTIAL_PROVIDER_CONFIGURATION").toHaveLength(40);
    // A type whose constant is no name: the kind only.
    for (const type of [
      "androidx.credentials.GetCredentialException",
      "androidx.credentials.TYPE_ERROR_404",
      "androidx.credentials.TYPE_GET_RESTORE_CREDENTIAL_PROVIDER_CONFIGURATION_EXCEPTION"
    ]) {
      expect([type, typeOf(`${type}: Unknown error`)]).toEqual([
        type,
        credentialManager(null, "Unknown error")
      ]);
    }
  });

  it("keeps of its message the start that is plain words, and its code always", () => {
    for (const message of [
      "Cannot reach accounts.google.com",
      "Failed after 12345 ms",
      "No passkey for Alice",
      `Invalid credential ${ID}`,
      INVOICE,
      "getCredentialAsync no provider dependencies found",
      ""
    ]) {
      expect([message, typeOf(`${NOT_ALLOWED}: ${message}`)]).toEqual([
        message,
        credentialManager("NOT_ALLOWED_ERROR", null)
      ]);
    }
    expect(typeOf(`${NOT_ALLOWED}: The operation was not allowed: ${ADDRESS}`)).toEqual(
      credentialManager("NOT_ALLOWED_ERROR", "The operation was not allowed")
    );
    // Without messages: the code only.
    expect(typeOf(`${NOT_ALLOWED}: The request is not allowed`, false)).toEqual(
      credentialManager("NOT_ALLOWED_ERROR", null)
    );
  });

  it("reads no type out of Credential Manager's namespaces, nor anywhere but at the start", () => {
    for (const text of [
      // A provider's own type (GetCredentialCustomException).
      "com.example.TYPE_X: Custom failure",
      "android.credentials.GetCredentialException.TYPE_UNKNOWN/com.example.TYPE_X: Custom failure",
      "androidx.credentialsX.TYPE_UNKNOWN: Unknown error",
      "androidx.credentials.TYPE_A/androidx.credentials.TYPE_B/androidx.credentials.TYPE_C: x",
      // No message after it.
      "android.credentials.GetCredentialException.TYPE_UNKNOWN",
      "Passkey failed: android.credentials.GetCredentialException.TYPE_UNKNOWN: Unknown error"
    ]) {
      expect([text, typeOf(text)]).toEqual([text, null]);
    }
    expect(
      describeError(
        android(
          "Passkey failed: android.credentials.GetCredentialException.TYPE_UNKNOWN: Unknown error"
        )
      )?.cause
    ).toEqual({ kind: "Error", code: "Generic", message: "Passkey failed", cause: null });
  });

  it("never throws for an error the SDK's error wraps that does", () => {
    const throwingTag = Object.defineProperty({}, "tag", {
      get() {
        throw new Error("No");
      }
    });
    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();
    const throwingArray = new Proxy([], {
      get(target, key) {
        if (key === "0") throw new Error("No");
        return Reflect.get(target, key) as unknown;
      }
    });
    for (const inner of [[throwingTag], [revoked], throwingArray]) {
      const error = Object.assign(new Error("PasskeyError.Prf"), { tag: "Prf", inner });
      expect(describeError(error)).toEqual({
        kind: "Error",
        code: "Prf",
        message: null,
        cause: null
      });
    }
  });

  it("is in the journal of a failed unlocking, read back as it was written", () => {
    const sdkError = android(`${NOT_ALLOWED}: The request is not allowed`);
    logFailure(
      "Unlocking failed",
      new PasskeyError("failed", sdkError.message, { cause: sdkError })
    );
    const [entry] = readLog().entries;
    expect(entry).toEqual({
      at: expect.any(Number),
      level: "warning",
      event: "Unlocking failed",
      error: {
        kind: "PasskeyError",
        code: "failed",
        message: null,
        cause: {
          kind: "Error",
          code: "Prf",
          message: null,
          cause: {
            kind: "Error",
            code: "Generic",
            message: null,
            cause: credentialManager("NOT_ALLOWED_ERROR", "The request is not allowed")
          }
        }
      },
      build: null,
      skipped: 0
    });
    expect(parseLogEntry(JSON.parse(JSON.stringify(entry)))).toEqual(entry);
    // From its file, when the app starts again.
    resetLog();
    expect(readLog().entries).toEqual([entry]);
    // Its four levels fill MAX_CAUSES: one more above leaves out the last.
    const wrapped = new Error("Above", {
      cause: new PasskeyError("failed", sdkError.message, { cause: sdkError })
    });
    expect(describeError(wrapped)?.cause?.cause?.cause).toEqual({
      kind: "Error",
      code: "Generic",
      message: null,
      cause: null
    });
  });
});

describe("the level of a failure", () => {
  /** The level of the entry logFailure writes for `error`. */
  function levelOf(error: unknown): string | undefined {
    resetLog();
    fileSystem.resetFileSystem();
    logFailure("Passkey logIn failed", error);
    return readLog().entries.at(-1)?.level;
  }
  const prompt = (code: "cancelled" | "timedOut") =>
    new breez.PasskeyError.Prf(
      code === "cancelled"
        ? new breez.PrfProviderError.UserCancelled()
        : new breez.PrfProviderError.UserTimedOut()
    );

  it("notes a passkey prompt closed by the user, or on its timeout, as an info", () => {
    for (const code of ["cancelled", "timedOut"] as const) {
      const error = new PasskeyError(code, "PasskeyError.Prf", { cause: prompt(code) });
      expect([code, levelOf(error)]).toEqual([code, "info"]);
      // Written as it is, its causes too.
      expect(readLog().entries.at(-1)).toMatchObject({
        event: "Passkey logIn failed",
        error: describeError(error)
      });
    }
  });

  it("notes every other failure as a warning, a dismissal below another error too", () => {
    const codes: PasskeyErrorCode[] = [
      "failed",
      "noCredential",
      "prfUnsupported",
      "createdNotDerived",
      "alreadyExists",
      "notAssociated",
      "notConfigured",
      "unsupported"
    ];
    for (const code of codes) {
      expect([code, levelOf(new PasskeyError(code, "x"))]).toEqual([code, "warning"]);
    }
    // The passkey exists, its account is not finished: whatever closed the second prompt.
    expect(
      levelOf(new PasskeyError("createdNotDerived", "x", { cause: prompt("cancelled") }))
    ).toBe("warning");
    // The error logged only counts, never its causes.
    expect(
      levelOf(new WalletError("requestFailed", "x", { cause: new PasskeyError("cancelled", "x") }))
    ).toBe("warning");
    expect(levelOf(prompt("cancelled"))).toBe("warning");
    // Not the app's PasskeyError.
    expect(
      levelOf(Object.assign(new Error("x"), { name: "PasskeyError", code: "cancelled" }))
    ).toBe("warning");
    expect(levelOf(undefined)).toBe("warning");
    // Never throws, for an error that cannot even be told apart.
    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(() => logFailure("Passkey logIn failed", revoked)).not.toThrow();
  });

  it("tells the console of development as before", () => {
    const error = new PasskeyError("cancelled", "Dismissed");
    logFailure("Unlocking failed", error);
    expect(console.warn).toHaveBeenCalledWith("Unlocking failed", error);
  });
});

describe("parseLogEntry", () => {
  const error = { kind: "TypeError", code: null, message: "Network request failed", cause: null };
  const entry: LogEntry = {
    at: 1_760_000_000_000,
    level: "warning",
    event: "Syncing the team's channels failed",
    error,
    build: null,
    skipped: 2
  };

  it("reads back what the journal writes", () => {
    expect(parseLogEntry(JSON.parse(JSON.stringify(entry)))).toEqual(entry);
  });

  it("refuses an entry out of shape, or holding a value", () => {
    for (const changed of [
      { ...entry, level: "toString" },
      { ...entry, at: -1 },
      { ...entry, skipped: 1.5 },
      { ...entry, event: `Paid ${INVOICE}` },
      { ...entry, build: "3.0.0 <script>" },
      { ...entry, error: { ...error, message: `Bad ${ADDRESS}` } },
      { ...entry, error: { ...error, message: "Unknown member Alice" } },
      { ...entry, error: { ...error, code: ID } },
      { ...entry, error: { ...error, cause: "x" } }
    ]) {
      expect(parseLogEntry(changed)).toBeNull();
    }
  });
});

describe("the journal on file", () => {
  it("is in the cache, a line naming its format, then each entry appended as it comes", () => {
    logFailure("Syncing the team's channels failed", new TypeError("Network request failed"));
    expect(fileLines()).toHaveLength(2);
    expect(JSON.parse(fileLines()[0]!)).toEqual({ log: "sattleme-app-log", version: 1 });
    logEvent("App in the background");
    expect(fileLines()).toHaveLength(3);
    expect(JSON.parse(fileLines()[2]!)).toMatchObject({
      level: "info",
      event: "App in the background",
      error: null
    });
  });

  it("appends without reading the journal: its first line only, once a session", () => {
    journalOnFile(Array.from({ length: 50 }, (_, n) => entryLine(eventNamed(n), Date.now())));
    resetLog();
    const textSync = jest.spyOn(fileSystem.File.prototype, "textSync");
    const open = jest.spyOn(fileSystem.File.prototype, "open");
    logEvent("App in the foreground");
    logEvent("App in the background");
    expect(textSync).not.toHaveBeenCalled();
    // The first line read once (ReadOnly), then each entry appended.
    expect(open.mock.calls.map(([mode]) => mode)).toEqual(["r", "wa", "wa"]);
    expect(readLog().entries).toHaveLength(52);
  });

  it("is read again when the app starts again; a line cut short stays alone, left out", () => {
    logFailure("Reading the rate failed", new Error("No answer in time"));
    // The app stopped while writing an entry: its line cut short.
    fileSystem.files.set(JOURNAL, `${fileSystem.files.get(JOURNAL)}\n{"at":17600000`);
    resetLog();
    logEvent("App in the foreground");
    expect(readLog().entries.map(({ event }) => event)).toEqual([
      "Reading the rate failed",
      "App in the foreground"
    ]);
  });

  it("never keeps a value of the app's, whatever an error says", () => {
    const sdk = Object.assign(new Error(`Insufficient funds for ${INVOICE}: 150000 sats`), {
      code: ID,
      cause: new Error(`Key ${KEY} rejected by https://relay.example/${TOKEN}`, {
        cause: new Error("Unknown member Alice Smith at relay.bakery.example")
      })
    });
    logFailure(`Paying ${ADDRESS} failed`, sdk);
    const written = fileSystem.files.get(JOURNAL) ?? "";
    for (const value of [INVOICE, ADDRESS, KEY, ID, TOKEN, "150000", "relay", "Alice", "Smith"]) {
      expect([value, written.includes(value)]).toEqual([value, false]);
    }
    expect(readLog().entries[0]).toMatchObject({
      event: "An event whose text was left out",
      error: { kind: "Error", code: null, message: null, cause: { kind: "Error", message: null } }
    });
  });

  it(`gives its last ${MAX_LOG_ENTRIES} entries`, () => {
    const now = Date.now();
    const lines = Array.from({ length: MAX_LOG_ENTRIES + 300 }, (_, n) =>
      entryLine(eventNamed(n), now)
    );
    journalOnFile(lines);
    resetLog();
    const { entries } = readLog();
    expect(entries).toHaveLength(MAX_LOG_ENTRIES);
    expect(entries[0]?.event).toBe(eventNamed(300));
    expect(entries.at(-1)?.event).toBe(eventNamed(MAX_LOG_ENTRIES + 299));
  });

  it(`keeps its last entries once past ${MAX_LOG_BYTES} bytes`, () => {
    const now = Date.now();
    const count = Math.ceil(MAX_LOG_BYTES / entryLine(eventNamed(0), now).length);
    journalOnFile(Array.from({ length: count }, (_, n) => entryLine(eventNamed(n), now)));
    resetLog();
    logEvent("App in the foreground");
    const size = new TextEncoder().encode(fileSystem.files.get(JOURNAL)!).length;
    expect(size).toBeLessThanOrEqual(MAX_LOG_BYTES / 2 + HEADER.length);
    const { entries } = readLog();
    expect(entries.length).toBeLessThanOrEqual(MAX_LOG_ENTRIES);
    expect(entries.at(-1)?.event).toBe("App in the foreground");
    expect(entries.at(-2)?.event).toBe(eventNamed(count - 1));
  });

  it("gives no entry older than its retention", () => {
    jest.useFakeTimers({ now: Date.parse("2026-09-01T10:00:00Z") });
    logEvent("App in the background");
    jest.setSystemTime(Date.parse("2026-09-01T10:00:00Z") + LOG_RETENTION_MS - 1000);
    logEvent("App in the foreground");
    jest.setSystemTime(Date.parse("2026-09-01T10:00:00Z") + LOG_RETENTION_MS + 1000);
    expect(readLog().entries.map(({ event }) => event)).toEqual(["App in the foreground"]);
  });

  it("never writes over a newer app's journal: this session's entries kept in memory", () => {
    const newer = `${JSON.stringify({ log: "sattleme-app-log", version: 2 })}\n{"whatever":true}`;
    new fileSystem.Directory(DIRECTORY).create({ intermediates: true });
    fileSystem.files.set(JOURNAL, newer);
    resetLog();
    logFailure("Reading the rate failed", new Error("No answer in time"));
    expect(fileSystem.files.get(JOURNAL)).toBe(newer);
    expect(readLog().entries.map(({ event }) => event)).toEqual(["Reading the rate failed"]);
  });

  it("starts again a journal of no format of its own", () => {
    new fileSystem.Directory(DIRECTORY).create({ intermediates: true });
    fileSystem.files.set(JOURNAL, "garbage\n{}\n");
    resetLog();
    logEvent("App in the foreground");
    expect(JSON.parse(fileLines()[0]!)).toEqual({ log: "sattleme-app-log", version: 1 });
    expect(readLog().entries.map(({ event }) => event)).toEqual(["App in the foreground"]);
  });

  it("never throws: an entry the disk refuses is lost, the next one written", () => {
    logEvent("App in the background");
    const open = jest.spyOn(fileSystem.File.prototype, "open").mockImplementationOnce(() => {
      throw new Error("No space left on device");
    });
    expect(() => logFailure("Saving a setting failed", new Error("Disk full"))).not.toThrow();
    open.mockRestore();
    logEvent("App in the foreground");
    expect(readLog().entries.map(({ event }) => event)).toEqual([
      "App in the background",
      "App in the foreground"
    ]);
  });

  it("tells the console too, in development", () => {
    const error = new Error("No answer in time");
    logFailure("Reading the rate failed", error);
    expect(console.warn).toHaveBeenCalledWith("Reading the rate failed", error);
  });
});

describe("bursts", () => {
  it(`writes ${LOG_BURST} entries of a failure that repeats, then counts the others`, () => {
    jest.useFakeTimers({ now: Date.parse("2026-10-15T08:00:00Z") });
    for (let n = 0; n < 40; n += 1) {
      logFailure("Reading the rate failed", new TypeError("Network request failed"));
      jest.advanceTimersByTime(1000);
    }
    // Another failure of the same event: an entry of its own.
    logFailure("Reading the rate failed", Object.assign(new Error("x"), { code: "timeout" }));
    let log = readLog();
    expect(log.entries).toHaveLength(LOG_BURST + 1);
    expect(log.leftOut).toEqual([
      {
        level: "warning",
        event: "Reading the rate failed",
        kind: "TypeError",
        code: null,
        count: 40 - LOG_BURST,
        lastAt: Date.parse("2026-10-15T08:00:39Z")
      }
    ]);

    // Its window over: written again, saying how many were left out.
    jest.setSystemTime(Date.parse("2026-10-15T08:00:00Z") + LOG_BURST_WINDOW_MS);
    logFailure("Reading the rate failed", new TypeError("Network request failed"));
    log = readLog();
    expect(log.entries.at(-1)).toMatchObject({ skipped: 40 - LOG_BURST });
    expect(log.leftOut).toEqual([]);
  });
});

describe("outages", () => {
  const EVENT = "Relay 6 of 9 did not take a write";
  const START = Date.parse("2026-10-15T08:00:00Z");
  const error = () => Object.assign(new Error("x"), { name: "RelayTimeout" });
  const SOURCE = "wss://relay.bakery.example";

  it("write a harmless failure once until its source works again, an hour later at least", () => {
    jest.useFakeTimers({ now: START });
    for (let n = 0; n < 100; n += 1) {
      logOutage(SOURCE, EVENT, error(), true);
      jest.advanceTimersByTime(LOG_BURST_WINDOW_MS);
    }
    let log = readLog();
    expect(log.entries).toHaveLength(1);
    expect(log.leftOut).toEqual([
      {
        level: "warning",
        event: EVENT,
        kind: "RelayTimeout",
        code: null,
        count: 99,
        lastAt: START + 99 * LOG_BURST_WINDOW_MS
      }
    ]);
    // Of another source, its own outage.
    logWorking("wss://other.bakery.example");
    logOutage(SOURCE, EVENT, error(), true);
    expect(readLog().entries).toHaveLength(1);
    logWorking(SOURCE);
    logOutage(SOURCE, EVENT, error(), true);
    log = readLog();
    expect(log.entries.map(({ skipped }) => skipped)).toEqual([0, 100]);
    expect(log.leftOut).toEqual([]);
    // Works, then fails within the hour: the same outage.
    logWorking(SOURCE);
    jest.advanceTimersByTime(OUTAGE_ENTRY_GAP_MS - 1);
    logOutage(SOURCE, EVENT, error(), true);
    expect(readLog().entries).toHaveLength(2);
    jest.advanceTimersByTime(1);
    logOutage(SOURCE, EVENT, error(), true);
    expect(readLog().entries.at(-1)).toMatchObject({ skipped: 1 });
    expect(fileLines().join()).not.toContain("bakery");
  });

  it("write each failure that is not harmless, within the bound of a burst", () => {
    jest.useFakeTimers({ now: START });
    logOutage(SOURCE, EVENT, error(), true);
    logOutage(SOURCE, EVENT, error(), true);
    // What was left out shows in the next entry, whatever wrote it.
    logOutage(SOURCE, EVENT, error(), false);
    expect(readLog().entries.map(({ skipped }) => skipped)).toEqual([0, 1]);
    for (let n = 0; n < 10; n += 1) logOutage(SOURCE, EVENT, error(), false);
    expect(readLog().entries).toHaveLength(LOG_BURST);
    expect(readLog().leftOut).toMatchObject([{ count: 12 - LOG_BURST }]);
  });

  it("write a failure the app expects as an info, counted as any other", () => {
    jest.useFakeTimers({ now: START });
    for (let n = 0; n < 3; n += 1) logOutage(SOURCE, EVENT, error(), true, true);
    logOutage(SOURCE, EVENT, error(), false, true);
    const expected = { level: "info", event: EVENT, error: describeError(error()) };
    expect(readLog()).toMatchObject({
      entries: [
        { ...expected, skipped: 0 },
        { ...expected, skipped: 2 }
      ],
      leftOut: []
    });
    expect(console.warn).toHaveBeenCalledWith(EVENT, error());
  });
});

describe('"Log out"', () => {
  it("removes the journal: nothing of it is written again", async () => {
    logFailure("Syncing the team's channels failed", new TypeError("Network request failed"));
    await wipeDevice();
    expect(fileSystem.files.has(JOURNAL)).toBe(false);
    expect(readLog().entries).toEqual([]);
    logEvent("App in the foreground");
    expect(readLog().entries.map(({ event }) => event)).toEqual(["App in the foreground"]);
    expect(fileLines()).toHaveLength(2);
  });
});

describe("the app's start, its comings and goings, its uncaught errors", () => {
  const info = {
    variant: "staging",
    version: "3.0.0",
    buildNumber: "3000000",
    commit: "f82ecab",
    updates: {
      channel: "staging",
      runtimeVersion: "abc",
      updateId: "1a2b3c4d-0000-4000-8000-000000000000"
    }
  };

  it("notes the build", () => {
    jest.spyOn(Platform, "Version", "get").mockReturnValue("18.1");
    expect(appBuild(info)).toBe(
      `3.0.0 (3000000) f82ecab staging update 1a2b3c4d ${Platform.OS} 18.1`
    );
    logStart(appBuild(info));
    expect(readLog().entries[0]).toMatchObject({ event: "App started", build: appBuild(info) });
    // A build out of shape is not noted.
    logStart("3.0.0 <script>");
    expect(readLog().entries[1]).toMatchObject({ event: "App started", build: null });
  });

  it("notes the app's comings and goings, and an error before React Native's handler", () => {
    const previous = jest.fn();
    const saved = Object.getOwnPropertyDescriptor(globalThis, "ErrorUtils");
    let handler: ((error: unknown, isFatal?: boolean) => void) | null = null;
    Object.defineProperty(globalThis, "ErrorUtils", {
      value: {
        getGlobalHandler: () => previous,
        setGlobalHandler: (next: typeof handler) => (handler = next)
      },
      configurable: true
    });
    const listeners: ((state: string) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener as (state: string) => void);
      return { remove: () => undefined };
    });
    try {
      startAppLog(info);
      // Once only.
      startAppLog(info);
      for (const state of ["inactive", "background", "background", "active"]) {
        for (const listener of listeners) listener(state);
      }
      expect(readLog().entries.map(({ event }) => event)).toEqual([
        "App started",
        "App in the background",
        "App in the foreground"
      ]);

      const crash = new TypeError("Cannot read properties of undefined");
      previous.mockImplementation(() => {
        // On file before React Native's handler stops the app.
        expect(fileSystem.files.get(JOURNAL)).toContain("The app stopped on an uncaught error");
      });
      handler!(crash, true);
      expect(previous).toHaveBeenCalledWith(crash, true);
      expect(readLog().entries.at(-1)).toMatchObject({
        level: "error",
        event: "The app stopped on an uncaught error",
        error: { kind: "TypeError", message: "Cannot read properties of undefined" }
      });
    } finally {
      if (saved) Object.defineProperty(globalThis, "ErrorUtils", saved);
      else delete (globalThis as { ErrorUtils?: unknown }).ErrorUtils;
    }
  });

  it("notes an error while rendering, then lets it stop the app as before", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    function Broken(): ReactElement {
      throw new TypeError("Cannot read properties of undefined");
    }
    await expect(
      render(
        <LogRenderErrors>
          <Broken />
        </LogRenderErrors>
      )
    ).rejects.toThrow("Cannot read properties of undefined");
    expect(readLog().entries).toEqual([
      expect.objectContaining({
        level: "error",
        event: "The app stopped on an error while rendering",
        error: expect.objectContaining({ kind: "TypeError" })
      })
    ]);
  });

  it("renders its children as they are", async () => {
    const shown = await render(
      <LogRenderErrors>
        <Text>Charge</Text>
      </LogRenderErrors>
    );
    expect(shown.getByText("Charge")).toBeTruthy();
    await act(async () => undefined);
    expect(readLog().entries).toEqual([]);
  });

  it("notes the promises rejected with nothing to catch them, in a release build only", () => {
    let options: { onUnhandled(id: number, rejection: unknown): void } | null = null;
    const enablePromiseRejectionTracker = jest.fn((given: typeof options) => (options = given));
    const saved = Object.getOwnPropertyDescriptor(globalThis, "HermesInternal");
    const dev = Object.getOwnPropertyDescriptor(globalThis, "__DEV__");
    Object.defineProperty(globalThis, "HermesInternal", {
      value: { enablePromiseRejectionTracker },
      configurable: true
    });
    try {
      // Development: React Native's own tracker stays.
      logUnhandledRejections();
      expect(enablePromiseRejectionTracker).not.toHaveBeenCalled();
      Object.defineProperty(globalThis, "__DEV__", { value: false, configurable: true });
      logUnhandledRejections();
      logUnhandledRejections();
      expect(enablePromiseRejectionTracker).toHaveBeenCalledTimes(1);
      options!.onUnhandled(1, new Error("No answer in time"));
      expect(readLog().entries).toEqual([
        expect.objectContaining({
          level: "error",
          event: "A promise rejected with nothing to catch it",
          error: expect.objectContaining({ message: "No answer in time" })
        })
      ]);
    } finally {
      if (dev) Object.defineProperty(globalThis, "__DEV__", dev);
      if (saved) Object.defineProperty(globalThis, "HermesInternal", saved);
      else delete (globalThis as { HermesInternal?: unknown }).HermesInternal;
    }
  });
});
