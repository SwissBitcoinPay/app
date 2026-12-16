import "@/i18n";

import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { SecurityKeySheet } from "@/features/security-key/SecurityKeySheet";
import { openSecurityKeyPrompt, type SecurityKeyStep } from "@/lib/security-key/prompt";

/*
 * The security key's panel (SecurityKeySheet.tsx): a PIN goes to the key only within CTAP2's
 * limits, 4 characters to 63 bytes of UTF-8; a failure without a message of its own comes with
 * its code for support; a panel opened because the system's prompt could not create or offer the
 * passkey says so first.
 */

async function ask(step: SecurityKeyStep) {
  await render(<SecurityKeySheet />);
  const session = openSecurityKeyPrompt();
  let answer: Promise<unknown> = Promise.resolve();
  await act(async () => {
    answer = session.ask(step);
  });
  // Jest has no layout: the sheet waits for its height before sliding in.
  await fireEvent(screen.getByTestId("security-key-sheet"), "layout", {
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } }
  });
  return { session, answer };
}

function askPin() {
  return ask({ step: "pin", wrong: false, retries: null });
}

describe("SecurityKeySheet, waiting for the key", () => {
  it.each([
    [
      "noProvider",
      "No password manager is ready to save your passkey on this phone.",
      "Plug in your security key, or hold it against the back of the phone."
    ],
    [
      "noPasskey",
      "This phone offers no sattle.me passkey.",
      "If your passkey is on a security key, plug it in or hold it against the back of the phone."
    ]
  ] as const)("says first why it opened (%s), then what to do", async (reason, notice, wait) => {
    const { session } = await ask({ step: "connect", reason, notice: null });

    expect(screen.getByRole("alert")).toHaveTextContent(notice);
    expect(screen.getByText(wait)).toBeTruthy();
    expect(screen.getByTestId("security-key-cancel")).toBeTruthy();
    await act(async () => session.close());
  });

  it("says why a key is asked again instead", async () => {
    const { session } = await ask({ step: "connect", reason: "noProvider", notice: "keyMoved" });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The key moved away too early: keep it in place until the end."
    );
    expect(screen.queryByText(/No password manager/)).toBeNull();
    await act(async () => session.close());
  });

  it.each(["plugged", "fallback"] as const)("says nothing first when %s", async (reason) => {
    const { session } = await ask({ step: "connect", reason, notice: null });

    expect(screen.queryByTestId("security-key-notice")).toBeNull();
    await act(async () => session.close());
  });
});

describe("SecurityKeySheet, PIN", () => {
  it("submits a PIN within CTAP2's limits", async () => {
    const { session, answer } = await askPin();
    await fireEvent.changeText(screen.getByTestId("security-key-pin"), "1234");
    await fireEvent.press(screen.getByTestId("security-key-pin-submit"));

    await expect(answer).resolves.toEqual({ kind: "pin", pin: "1234" });
    await act(async () => session.close());
  });

  it("keeps a PIN over 63 bytes of UTF-8 from the key, though under 63 characters", async () => {
    const { session, answer } = await askPin();
    let answered = false;
    void answer.then(() => (answered = true));
    // 40 characters, 80 bytes of UTF-8.
    await fireEvent.changeText(screen.getByTestId("security-key-pin"), "é".repeat(40));
    await fireEvent.press(screen.getByTestId("security-key-pin-submit"));
    await act(async () => undefined);

    expect(answered).toBe(false);
    await act(async () => session.close());
  });
});

describe("SecurityKeySheet, failure", () => {
  it("tells an unexpected failure with its code for support", async () => {
    const { session, answer } = await ask({ step: "failed", failure: "failed", code: "ctap-27" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The key did not answer as expected. Try again."
    );
    expect(screen.getByLabelText("Code to give to support, ctap-27")).toBeTruthy();
    expect(screen.getByTestId("security-key-failure-detail-value")).toHaveTextContent("ctap-27");
    await fireEvent.press(screen.getByTestId("security-key-close"));

    await expect(answer).resolves.toEqual({ kind: "closed" });
    await act(async () => session.close());
  });

  it("tells the generic message with the code of a failure it has no message for", async () => {
    const { session } = await ask({
      step: "failed",
      failure: "connectionLost",
      code: "io-TagLostException"
    });
    expect(screen.getByText("The key did not answer as expected. Try again.")).toBeTruthy();
    expect(screen.getByTestId("security-key-failure-detail-value")).toHaveTextContent(
      "io-TagLostException"
    );
    await act(async () => session.close());
  });

  it("tells an unexpected failure without a code as before", async () => {
    const { session } = await ask({ step: "failed", failure: "failed", code: null });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The key did not answer as expected. Try again."
    );
    expect(screen.queryByText("Code to give to support")).toBeNull();
    expect(screen.queryByTestId("security-key-failure-detail")).toBeNull();
    await act(async () => session.close());
  });

  it("tells a failure it has a message for without its code", async () => {
    const { session } = await ask({ step: "failed", failure: "pinBlocked", code: "ctap-32" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your key's PIN is locked: reset the key with its maker's app."
    );
    expect(screen.queryByText("Code to give to support")).toBeNull();
    expect(screen.queryByText("ctap-32")).toBeNull();
    await act(async () => session.close());
  });
});
