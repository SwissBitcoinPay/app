/**
 * Mt Pelerin's API under Jest, in place of src/lib/mtpelerin/transport.ts (jest.setup.ts): an API
 * in memory (jest/mtpelerin-fake/server.ts), started afresh before each test (jest.after-env.ts)
 * without any profile, and handed to the test to seed it, drive what Mt Pelerin does on its side
 * and read the requests it got: `mtPelerin()`. Tests never reach Mt Pelerin.
 */
import type { MtpTransport } from "../src/lib/mtpelerin/api";
import type * as Scenarios from "./mtpelerin-fake/scenarios";
import type * as Server from "./mtpelerin-fake/server";

const { FakeMtPelerin } = jest.requireActual<typeof Server>("./mtpelerin-fake/server");
const { scenarioServer } = jest.requireActual<typeof Scenarios>("./mtpelerin-fake/scenarios");

let server: Server.FakeMtPelerin = new FakeMtPelerin();

/** The app's Mt Pelerin. */
export function mtPelerin(): Server.FakeMtPelerin {
  return server;
}

/** The app's Mt Pelerin as `scenario` sets it up for `lightningAddress`'s merchant. */
export function startScenario(
  scenario: Scenarios.Scenario,
  lightningAddress: string
): Server.FakeMtPelerin {
  server = scenarioServer(scenario, lightningAddress);
  return server;
}

/** Mt Pelerin without any profile (jest.after-env.ts). */
export function resetMtPelerin(): void {
  server = new FakeMtPelerin();
}

// The API of src/lib/mtpelerin/transport.ts.

export function mtPelerinTransport(): MtpTransport {
  return (request) => server.handle(request);
}
