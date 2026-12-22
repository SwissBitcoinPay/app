import { getWithTimeout } from "@/lib/http";

import { MAX_VOUT, outpoint } from "./replacement";

/*
 * Client of the Esplora REST API (mempool.space, or the merchant's own node:
 * src/features/onchain/explorer.ts), for the address of an invoice: which transactions pay it, how
 * deep they are. Answers are untrusted: every field is checked, an answer out of shape is refused.
 */

/** Per request: the payer may be waiting at the counter. */
export const CHAIN_TIMEOUT_MS = 10_000;

export type ChainErrorCode =
  /** No answer, or an HTTP error: network down, explorer unreachable. */
  | "network"
  /** An answer out of the API's shape. */
  | "invalidResponse";

/**
 * A failure of an explorer. Its message names the request (its URL, an address): the journal never
 * keeps it (safeText). Its `cause` says what failed, and the journal keeps that: an HTTP error
 * (HttpStatusError, its status), a timeout (TimeoutError), no network (TypeError).
 */
export class ChainError extends Error {
  readonly code: ChainErrorCode;

  constructor(code: ChainErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ChainError";
    this.code = code;
  }
}

/**
 * An answer of an explorer that is an HTTP error. `code` its status, a number the journal keeps
 * (describeError); `retryAfterMs` how long it asked to wait before the next request (its
 * `Retry-After`: parseRetryAfter), null when it did not say. Its message, its status only.
 */
export class HttpStatusError extends Error {
  readonly code: number;
  readonly retryAfterMs: number | null;

  constructor(status: number, retryAfterMs: number | null = null) {
    super(`HTTP ${status}`);
    this.name = "HttpStatusError";
    this.code = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** An HTTP-date (RFC 9110, IMF-fixdate): "Sun, 06 Nov 1994 08:49:37 GMT". */
const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/**
 * How long a `Retry-After` header asks to wait, in ms from `now`: whole seconds, or an HTTP-date.
 * Null when there is none, or it is out of shape, or past. Untrusted: the caller bounds it.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d{1,9}$/.test(text)) return Number(text) * 1000;
  if (!HTTP_DATE.test(text)) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) || at < now ? null : at - now;
}

/**
 * Whether `error` is an explorer asking to slow down: a ChainError `network` caused by an HTTP
 * 429 (too many requests) or 503 (overloaded), with how long it asked to wait (null: it did not
 * say). Null for any other failure (no network, a timeout, another HTTP error).
 */
export function explorerRefusal(error: unknown): { retryAfterMs: number | null } | null {
  if (!(error instanceof ChainError) || error.code !== "network") return null;
  const { cause } = error;
  if (!(cause instanceof HttpStatusError) || (cause.code !== 429 && cause.code !== 503)) {
    return null;
  }
  return { retryAfterMs: cause.retryAfterMs };
}

/**
 * Whether `error` is an explorer that did not answer: a ChainError `network` that is no HTTP error
 * (a timeout, a connection cut, no network: which one is not known for sure).
 */
export function explorerUnanswered(error: unknown): boolean {
  return (
    error instanceof ChainError &&
    error.code === "network" &&
    !(error.cause instanceof HttpStatusError)
  );
}

/**
 * The HttpStatusError of `response` (its status, its `Retry-After`), to throw when it is not a
 * success.
 */
export function httpStatusError(response: Response): HttpStatusError {
  return new HttpStatusError(
    response.status,
    parseRetryAfter(response.headers?.get("Retry-After") ?? null)
  );
}

export type ChainOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/** A transaction as far as one address is concerned. */
export type ChainTx = {
  txid: string;
  /** Sats it pays to the address: the sum of its outputs to it, exact. */
  received: bigint;
  confirmed: boolean;
  /** Height of its block when confirmed, else null. */
  blockHeight: number | null;
  /**
   * The coins it spends (`<txid>:<vout>`, replacement.ts), in its order: a transaction that spends
   * one of them too replaces it (RBF). A coinbase input spends none.
   */
  inputs: string[];
};

const TXID = /^[0-9a-f]{64}$/;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A whole, non-negative JSON number, else null. Sats (2.1e15 at most) are exact as numbers. */
function wholeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** The coins `vin` spends, or null when it is out of shape. */
function inputsOf(vin: unknown[]): string[] | null {
  const inputs: string[] = [];
  for (const input of vin) {
    if (!isObject(input)) return null;
    if (input.is_coinbase === true) continue;
    const vout = wholeNumber(input.vout);
    if (typeof input.txid !== "string" || !TXID.test(input.txid)) return null;
    if (vout === null || vout > MAX_VOUT) return null;
    inputs.push(outpoint(input.txid, vout));
  }
  return inputs;
}

/**
 * The transaction `value` (Esplora's format, also mempool.space's WebSocket's) as far as
 * `address` is concerned, or null when it is out of shape. `address` is lowercase, as Esplora
 * prints bech32 addresses.
 */
export function parseChainTx(value: unknown, address: string): ChainTx | null {
  if (!isObject(value) || typeof value.txid !== "string" || !TXID.test(value.txid)) return null;
  if (!Array.isArray(value.vout) || !Array.isArray(value.vin) || !isObject(value.status)) {
    return null;
  }
  const inputs = inputsOf(value.vin);
  if (!inputs) return null;
  let received = 0n;
  for (const output of value.vout) {
    if (!isObject(output)) return null;
    const sats = wholeNumber(output.value);
    if (sats === null) return null;
    if (output.scriptpubkey_address === address) received += BigInt(sats);
  }
  const { confirmed, block_height: height } = value.status;
  if (typeof confirmed !== "boolean") return null;
  const blockHeight = confirmed ? wholeNumber(height) : null;
  if (confirmed && blockHeight === null) return null;
  return { txid: value.txid, received, confirmed, blockHeight, inputs };
}

/**
 * GET `url` of an explorer, then `read` its answer. Rejects ChainError `network`, caused by what
 * failed: an HTTP error (HttpStatusError), the timeout, the network, a body that cannot be read.
 */
export async function getChain<T>(
  url: string,
  options: ChainOptions,
  read: (response: Response) => Promise<T>
): Promise<T> {
  try {
    return await getWithTimeout(
      url,
      options.fetchImpl ?? fetch,
      options.timeoutMs ?? CHAIN_TIMEOUT_MS,
      async (response) => {
        if (!response.ok) throw httpStatusError(response);
        return read(response);
      }
    );
  } catch (error) {
    throw new ChainError("network", `GET ${url} failed: ${String(error)}`, { cause: error });
  }
}

/**
 * The transactions paying `address` (`GET /address/:address/txs`: those in the mempool, then
 * the confirmed ones, newest first). Those paying it nothing (spending from it) are left out.
 */
export async function fetchAddressTxs(
  baseUrl: string,
  address: string,
  options: ChainOptions = {}
): Promise<ChainTx[]> {
  const url = `${baseUrl}/address/${address}/txs`;
  const body = await getChain(url, options, (response) => response.json() as Promise<unknown>);
  if (!Array.isArray(body)) throw new ChainError("invalidResponse", `GET ${url}: not a list`);
  const txs: ChainTx[] = [];
  for (const item of body) {
    const tx = parseChainTx(item, address);
    if (!tx) throw new ChainError("invalidResponse", `GET ${url}: a transaction out of shape`);
    if (tx.received > 0n) txs.push(tx);
  }
  return txs;
}

/** The transaction `txid` as far as `address` is concerned (`GET /tx/:txid`). */
export async function fetchTx(
  baseUrl: string,
  txid: string,
  address: string,
  options: ChainOptions = {}
): Promise<ChainTx> {
  const url = `${baseUrl}/tx/${txid}`;
  const body = await getChain(url, options, (response) => response.json() as Promise<unknown>);
  const tx = parseChainTx(body, address);
  if (!tx || tx.txid !== txid) throw new ChainError("invalidResponse", `GET ${url}: out of shape`);
  return tx;
}

/** Height of the chain's last block (`GET /blocks/tip/height`, plain text). */
export async function fetchTipHeight(baseUrl: string, options: ChainOptions = {}): Promise<number> {
  const url = `${baseUrl}/blocks/tip/height`;
  const text = await getChain(url, options, (response) => response.text());
  const height = /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null;
  if (height === null) throw new ChainError("invalidResponse", `GET ${url}: not a height`);
  return height;
}

const BLOCK_HASH = /^[0-9a-f]{64}$/;

/**
 * When the chain's last block was made (`GET /blocks/tip/hash`, then `GET /block/:hash`: its
 * header's `timestamp`, Unix seconds): how far behind an explorer is ("Bitcoin node",
 * src/features/onchain/node-test.ts).
 */
export async function fetchTipTime(baseUrl: string, options: ChainOptions = {}): Promise<number> {
  const hashUrl = `${baseUrl}/blocks/tip/hash`;
  const hash = (await getChain(hashUrl, options, (response) => response.text())).trim();
  if (!BLOCK_HASH.test(hash)) throw new ChainError("invalidResponse", `GET ${hashUrl}: not a hash`);
  const url = `${baseUrl}/block/${hash}`;
  const body = await getChain(url, options, (response) => response.json() as Promise<unknown>);
  const time = isObject(body) && body.id === hash ? wholeNumber(body.timestamp) : null;
  if (time === null) throw new ChainError("invalidResponse", `GET ${url}: out of shape`);
  return time;
}
