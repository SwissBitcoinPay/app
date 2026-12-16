/*
 * An entry of the app's journal (journal.ts, log.ts): what happened on this device, for support
 * ("Contact support"). Technical events
 * only: the code's own texts, the kinds and codes of errors, their messages when they are plain
 * words. Never an amount, an address, an invoice, a key, a link nor a host; names and identifiers
 * kept out as far as their words show them (safeText). A text that could hold one is left out
 * whole, never cut or masked. The one exception, an error of the Breez SDK: its text is a chain
 * of causes ("Service error: request error: status: …"), of which the journal keeps the start, up
 * to its first part that is not plain words, the code of a refusal of the Spark operators, and the
 * type of a failure of Android's Credential Manager (sdkDetail). Its errors that wrap another
 * (PasskeyError.Prf) have it as their cause. Pure.
 */

export type LogLevel = "info" | "warning" | "error";

export type LoggedError = {
  /** Its kind: its `name` ("TypeError", "WalletError"). */
  kind: string;
  /** Its own code ("requestFailed"), when it has one. */
  code: string | null;
  /**
   * Its message when it is plain words (safeText, from elsewhere), else null. Of an error of the
   * Breez SDK, the start of the chain of causes its text tells, its parts each plain words
   * (sdkChain): the part after one that is not may be a value (an address, an invoice, an id).
   */
  message: string | null;
  /**
   * What caused it (`cause`), described the same way, MAX_CAUSES levels at most. Of an error of
   * the Breez SDK that the Spark operators refused, their gRPC status instead (kind GrpcStatus,
   * its code, its message when plain words), told by its text only; of one that tells a failure of
   * Android's Credential Manager, its type the same way (kind CredentialManager). Of an error of
   * the SDK that wraps another of its errors in `inner[0]` (PasskeyError.Prf), that one.
   */
  cause: LoggedError | null;
};

export type LogEntry = {
  /** When it happened (ms since the epoch, the device's clock). */
  at: number;
  level: LogLevel;
  /** What happened, a text of the code: "Syncing the team's channels failed". */
  event: string;
  error: LoggedError | null;
  /** The app's build (version, number, commit, update), on "App started" only. */
  build: string | null;
  /** How many times the same entry was left out just before this one (a burst, log.ts). */
  skipped: number;
};

/** The longest text kept: an event, a message. */
export const MAX_TEXT_LENGTH = 200;
/** Longer than this, a word is no word: a key, an address, an encoded value. */
const MAX_WORD_LENGTH = 24;
/** Below an error, the causes described (a WalletError's SDK error, its own cause…). */
const MAX_CAUSES = 3;

/*
 * A word: letters of the app's languages (Latin script, accents included), the punctuation of a
 * sentence, and at most one number (3 digits at most, the code's own texts only). No @, /, =, #,
 * %, &, +, _ nor brackets, and no dot or colon inside a word: no mail, Lightning address, host,
 * URL, scheme, path, query nor encoded value gets through. Explicit ranges, not \p{L}: Hermes'
 * support of Unicode property escapes is not relied on.
 */
const LETTER = "A-Za-zÀ-ÖØ-öø-ÿĀ-ž";
const SIGNS = "'’.,;:!?()«»\"\\-";
const WORDS = {
  elsewhere: new RegExp(`^[${LETTER}${SIGNS}]*$`),
  code: new RegExp(`^[${LETTER}${SIGNS}]*[0-9]{0,3}[${LETTER}${SIGNS}]*$`)
} as const;
/** A dot or a colon between two letters or digits: "relay.example.ch", "mailto:x", "a.b". */
const INNER_SIGN = new RegExp(`[${LETTER}0-9][.:][${LETTER}0-9]`);
const NOT_LETTER = new RegExp(`[^${LETTER}]`, "g");

/**
 * Whether a word of a text from elsewhere has the case of a technical message: lower case, or an
 * acronym ("JSON", "HTTP": 5 capitals at most), or a capital first letter for the first word
 * only. A capital elsewhere ("Alice", "Smith"), or inside a word (a token: "AbCdEf"): no.
 */
function plainCase(word: string, first: boolean): boolean {
  const letters = word.replace(NOT_LETTER, "");
  if (letters === letters.toLowerCase()) return true;
  if (letters === letters.toUpperCase()) return letters.length >= 2 && letters.length <= 5;
  const rest = letters.slice(1);
  return first && rest === rest.toLowerCase();
}

/**
 * Where a text comes from: the code's own words (an event: "Reading the LUD-21 answer failed"),
 * or elsewhere (an error's message, written by a library, a server, maybe from what someone typed):
 * no digit at all there, so no amount of any size, and no capital but the first word's, so no name.
 */
export type TextSource = "code" | "elsewhere";

/**
 * `value` when it is a text of plain words (WORDS), MAX_TEXT_LENGTH characters at most, its spaces
 * collapsed; null otherwise, whole.
 */
export function safeText(value: unknown, from: TextSource): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length === 0 || text.length > MAX_TEXT_LENGTH) return null;
  const words = text.split(" ");
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    if (word.length > MAX_WORD_LENGTH || !WORDS[from].test(word) || INNER_SIGN.test(word)) {
      return null;
    }
    if (from === "elsewhere" && !plainCase(word, index === 0)) return null;
  }
  return text;
}

/**
 * An error's kind or code: one word ("TypeError", "requestFailed", "ERR_NETWORK"), 3 digits at
 * most: never an identifier nor a value.
 */
export function isName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(value) &&
    value.replace(/[^0-9]/g, "").length <= 3
  );
}

/** A numeric code ("-1", "404"): an integer of up to 3 digits. */
function isNumericCode(value: unknown): value is string {
  return typeof value === "string" && /^-?[0-9]{1,3}$/.test(value);
}

/*
 * The Breez SDK (0.29.0) tells a failure of the Spark wallet in a text. On iOS and Android its
 * uniffi bindings throw an `SdkError` whose message is its type and variant only
 * ("SdkError.SparkError", which safeText refuses), its variant in `tag` and the text in
 * `inner[0]` (a frozen array; an object for the variants with fields). On the web the SDK throws
 * a plain Error whose message is that text after SPARK_SDK_ERROR_PREFIX (`SdkError`'s Display,
 * crates/breez-sdk/wasm/src/error.rs), without `tag`. The text is Rust's Display of the error: its
 * causes, each after ": " ("Service error: ", "Tree service error: ", "Operator RPC error: "…),
 * and for a refusal of the Spark operators tonic's Status (tonic 0.12.3): `status: <Code>,
 * message: "<text>", details: […], metadata: MetadataMap { … }`. On Android, a failure of
 * Credential Manager that the SDK's passkey module does not classify comes as
 * PrfProviderError.Generic (PasskeyError.Prf's `inner[0]`), its text `<type>: <message>`
 * (CredentialManagerPrfCore's toCoreException): the exception's type, a constant of Credential
 * Manager ("android.credentials.GetCredentialException.TYPE_UNKNOWN",
 * "androidx.credentials.TYPE_GET_CREDENTIAL_UNSUPPORTED_EXCEPTION"), or for a WebAuthn error two
 * joined by "/" (DomExceptionUtils' SEPARATOR: "…TYPE_GET_PUBLIC_KEY_CREDENTIAL_DOM_EXCEPTION/
 * androidx.credentials.TYPE_NOT_ALLOWED_ERROR"). All to read again on each update of the SDK:
 * tonic 0.13 and later write `code: '…'`, and the status is then not read (the chain before it
 * still is); another text of Credential Manager's failures is read as a chain.
 */
const SPARK_SDK_ERROR_PREFIX = "SparkSdkError: ";
/** The code of an error of the web SDK read by its prefix, the variant the bindings would name. */
const SPARK_ERROR_CODE = "SparkError";
/** gRPC's status codes, as tonic's `Code` names them (its Debug). */
const GRPC_CODES: readonly string[] = [
  "Ok",
  "Cancelled",
  "Unknown",
  "InvalidArgument",
  "DeadlineExceeded",
  "NotFound",
  "AlreadyExists",
  "PermissionDenied",
  "ResourceExhausted",
  "FailedPrecondition",
  "Aborted",
  "OutOfRange",
  "Unimplemented",
  "Internal",
  "Unavailable",
  "DataLoss",
  "Unauthenticated"
];
/**
 * tonic's Status, at the start of the text or after ": ": its code, then its message (Rust's
 * Debug of a str: quoted, a quote or a backslash inside escaped) up to the first quote or
 * backslash, and which of them ends it.
 */
const GRPC_STATUS = /(?:^|: )status: ([A-Za-z]{1,20}), message: "([^"\\]*)(["\\])/;
/** The kind of the status of a refusal of the Spark operators, below the SDK's error. */
const GRPC_STATUS_KIND = "GrpcStatus";
/**
 * A type of Credential Manager's exceptions, in its own namespaces only: a provider's own type
 * (GetCredentialCustomException) is any text.
 */
const CREDENTIAL_TYPE = "(?:android|androidx)\\.credentials\\.[A-Za-z0-9_.]{1,100}";
/** Credential Manager's type at the start of the text, or two joined by "/", then ": ". */
const CREDENTIAL_MANAGER_TYPE = new RegExp(`^(${CREDENTIAL_TYPE})(?:/(${CREDENTIAL_TYPE}))?: `);
/** The constant a type ends with: "TYPE_NOT_ALLOWED_ERROR". */
const CREDENTIAL_CONSTANT = /^TYPE_[A-Z_]+$/;
/** The kind of the type of a failure of Credential Manager, below the SDK's error. */
const CREDENTIAL_MANAGER_KIND = "CredentialManager";
const FIRST_LETTER = new RegExp(`[${LETTER}]`);

/**
 * The text of an error of the Breez SDK (see above): its `inner[0]` when `tag` names a variant
 * and `inner` is an array that starts with a text. Never throws: `inner` may be a getter or a
 * proxy that does.
 */
function nativeSdkText(error: object): string | null {
  try {
    const { inner } = error as { inner?: unknown };
    if (!Array.isArray(inner)) return null;
    const text: unknown = inner[0];
    return typeof text === "string" ? text : null;
  } catch {
    return null;
  }
}

/**
 * The error a variant of the Breez SDK wraps, without a `cause` (uniffi sets none): its `inner[0]`
 * when it is an object whose own `tag` names a variant (PasskeyError.Prf: its PrfProviderError).
 * Never throws, like nativeSdkText.
 */
function nativeSdkInner(error: object): object | null {
  try {
    const { inner } = error as { inner?: unknown };
    if (!Array.isArray(inner)) return null;
    const wrapped: unknown = inner[0];
    if (typeof wrapped !== "object" || wrapped === null) return null;
    return isName((wrapped as { tag?: unknown }).tag) ? wrapped : null;
  } catch {
    return null;
  }
}

/**
 * A part of the chain after the first, as it reads inside a text: its first letter in lower case,
 * but in an acronym ("SSP", "RPC": 2 to 5 capitals), which plainCase lets through anywhere.
 */
function inChain(part: string): string {
  const space = part.indexOf(" ");
  const first = space === -1 ? part : part.slice(0, space);
  const letters = first.replace(NOT_LETTER, "");
  if (letters.length >= 2 && letters.length <= 5 && letters === letters.toUpperCase()) return part;
  return first.replace(FIRST_LETTER, (letter) => letter.toLowerCase()) + part.slice(first.length);
}

/**
 * The start of a chain of causes ("Operator RPC error: Transport error: error trying to connect:
 * tcp connect error: Connection refused (os error 111)"): its parts, split at ": ", up to the
 * first that is not plain words (safeText, from elsewhere), never one after it, joined by ": " as
 * one text that safeText keeps as it is (parseLogEntry checks it so): "Operator RPC error:
 * transport error: error trying to connect: tcp connect error". Null when its first part is not.
 */
function sdkChain(text: string): string | null {
  let chain: string | null = null;
  for (const part of text.split(": ")) {
    const plain = safeText(part, "elsewhere");
    if (plain === null) break;
    const longer: string = chain === null ? plain : `${chain}: ${inChain(plain)}`;
    if (safeText(longer, "elsewhere") !== longer) break;
    chain = longer;
  }
  return chain;
}

/**
 * The type of a failure of Credential Manager that starts `text` (see above), null without one:
 * its code the constant of its last type, without "TYPE_" nor "_EXCEPTION" ("NOT_ALLOWED_ERROR",
 * "GET_CREDENTIAL_UNSUPPORTED"), null when that is no name; its message the start of the rest as
 * a chain (sdkChain).
 */
function credentialManagerStatus(text: string, messages: boolean): LoggedError | null {
  const found = CREDENTIAL_MANAGER_TYPE.exec(text);
  if (!found) return null;
  const type = found[2] ?? found[1]!;
  const constant = type.slice(type.lastIndexOf(".") + 1);
  const code = CREDENTIAL_CONSTANT.test(constant)
    ? constant.slice("TYPE_".length).replace(/_EXCEPTION$/, "")
    : null;
  return {
    kind: CREDENTIAL_MANAGER_KIND,
    code: isName(code) ? code : null,
    message: messages ? sdkChain(text.slice(found[0].length)) : null,
    cause: null
  };
}

/**
 * What the journal keeps of the text of an error of the Breez SDK (see above): the start of its
 * chain of causes (sdkChain), before the operators' status if there is one; and that status, its
 * first one only, when its code is one of gRPC's: its message when plain words and unescaped. Of a
 * failure of Credential Manager, its type (credentialManagerStatus) and no chain.
 */
function sdkDetail(
  text: string,
  messages: boolean
): { chain: string | null; status: LoggedError | null } {
  const spaced = text.replace(/\s+/g, " ").trimStart();
  const credential = credentialManagerStatus(spaced, messages);
  if (credential) return { chain: null, status: credential };
  const found = GRPC_STATUS.exec(spaced);
  if (!found || !GRPC_CODES.includes(found[1]!)) {
    return { chain: messages ? sdkChain(spaced) : null, status: null };
  }
  const unescaped = found[3] === '"';
  return {
    chain: messages ? sdkChain(spaced.slice(0, found.index)) : null,
    status: {
      kind: GRPC_STATUS_KIND,
      code: found[1]!,
      message: messages && unescaped ? safeText(found[2], "elsewhere") : null,
      cause: null
    }
  };
}

/**
 * What the journal keeps of `error`: its kind, its code, its message when plain (`messages` false:
 * none, an error that may repeat what someone typed), its causes. Of an error of the Breez SDK,
 * the start of its chain and the operators' status or Credential Manager's type (sdkDetail), or
 * the error it wraps (nativeSdkInner).
 */
export function describeError(error: unknown, messages = true, depth = 0): LoggedError | null {
  if (error === undefined || error === null) return null;
  if (typeof error !== "object" && typeof error !== "function") {
    // Something thrown that is no error: its type, and a text when it is plain words.
    return {
      kind: typeof error,
      code: null,
      message: typeof error === "string" && messages ? safeText(error, "elsewhere") : null,
      cause: null
    };
  }
  const { name, code, tag, message, cause } = error as Record<string, unknown>;
  let ownCode: string | null = null;
  if (isName(code)) ownCode = code;
  else if (typeof code === "number" && isNumericCode(String(code))) ownCode = String(code);
  // The Breez SDK's errors (uniffi) name their variant `tag`.
  else if (isName(tag)) ownCode = tag;
  let sdkText = isName(tag) ? nativeSdkText(error) : null;
  if (
    ownCode === null &&
    typeof message === "string" &&
    message.startsWith(SPARK_SDK_ERROR_PREFIX)
  ) {
    ownCode = SPARK_ERROR_CODE;
    sdkText = message.slice(SPARK_SDK_ERROR_PREFIX.length);
  }
  const sdk = sdkText === null ? null : sdkDetail(sdkText, messages);
  const below = cause ?? (isName(tag) ? nativeSdkInner(error) : null);
  return {
    kind: isName(name) ? name : "Error",
    code: ownCode,
    message: sdk ? sdk.chain : messages ? safeText(message, "elsewhere") : null,
    // The operators' status, or Credential Manager's type, counts as a level of causes.
    cause: depth < MAX_CAUSES ? (sdk?.status ?? describeError(below, messages, depth + 1)) : null
  };
}

const LEVELS: Record<LogLevel, true> = { info: true, warning: true, error: true };

function isLevel(value: unknown): value is LogLevel {
  // `=== true`: never a name every object inherits ("toString"…).
  return typeof value === "string" && (LEVELS as Record<string, unknown>)[value] === true;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A build as appBuild writes it (lifecycle.ts): version, number, commit, variant, update. */
export function isBuild(value: unknown): value is string {
  return typeof value === "string" && /^[0-9A-Za-z .()_+-]{1,120}$/.test(value);
}

function parseError(value: unknown, depth: number): LoggedError | null | undefined {
  if (value === null) return null;
  if (depth > MAX_CAUSES || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (!isName(v.kind)) return undefined;
  let code: string | null = null;
  if (isName(v.code) || isNumericCode(v.code)) code = v.code;
  else if (v.code !== null) return undefined;
  let message: string | null = null;
  if (typeof v.message === "string" && safeText(v.message, "elsewhere") === v.message) {
    message = v.message;
  } else if (v.message !== null) return undefined;
  const cause = parseError(v.cause, depth + 1);
  if (cause === undefined) return undefined;
  return { kind: v.kind, code, message, cause };
}

/** An entry as the journal kept it, checked whole: null for anything else. */
export function parseLogEntry(value: unknown): LogEntry | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!isCount(v.at) || !isLevel(v.level) || !isCount(v.skipped)) return null;
  if (typeof v.event !== "string" || safeText(v.event, "code") !== v.event) return null;
  if (!(v.build === null || isBuild(v.build))) return null;
  const error = parseError(v.error, 0);
  if (error === undefined) return null;
  return { at: v.at, level: v.level, event: v.event, error, build: v.build, skipped: v.skipped };
}
