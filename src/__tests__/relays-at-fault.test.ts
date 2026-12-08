import { relayErrorCode } from "@/features/invoices/invoices";
import { relaysAtFault } from "@/features/relays/relays-at-fault";
import { RELAYS_ANSWERED_WITHIN_MS } from "@/config/relays";
import { queryRelays } from "@/lib/nostr/pool";

import type * as RelaysFake from "../../jest/nostr-relays";

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

/*
 * A write fewer than a majority of the relays took: the relays are at fault when one of them
 * answered this device lately (it is online), the connection otherwise.
 */

const RELAY = "wss://relay.example.com";
const CALL = { relays: [RELAY], channel: "account" as const, timeoutMs: 1000 };

beforeEach(() => {
  relays.resetRelays();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("whose fault a write the relays did not confirm is", () => {
  it("is the relays' once one answered lately, for as long as RELAYS_ANSWERED_WITHIN_MS", async () => {
    jest.useFakeTimers();
    expect(relaysAtFault()).toBe(false);
    await queryRelays({ kinds: [30078] }, CALL);
    expect(relaysAtFault()).toBe(true);
    await jest.advanceTimersByTimeAsync(RELAYS_ANSWERED_WITHIN_MS + 1);
    expect(relaysAtFault()).toBe(false);
  });

  it("is the connection's when no relay answers", async () => {
    relays.unreachable.add(RELAY);
    await queryRelays({ kinds: [30078] }, CALL);
    expect(relaysAtFault()).toBe(false);
  });

  it("names the relays in an invoice's failure to be saved or numbered, while online only", async () => {
    expect(relayErrorCode("unreachable")).toBe("unreachable");
    expect(relayErrorCode("number")).toBe("number");
    await queryRelays({ kinds: [30078] }, CALL);
    expect(relayErrorCode("unreachable")).toBe("relays");
    expect(relayErrorCode("number")).toBe("relays");
    // Not a relay's failure.
    expect(relayErrorCode("invalid")).toBe("invalid");
    expect(relayErrorCode("noAccount")).toBe("noAccount");
  });
});
