import "@/i18n";

import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { SecurityKeySheet } from "@/features/security-key/SecurityKeySheet";
import { openSecurityKeyPrompt } from "@/lib/security-key/prompt";

/*
 * The PIN step of the security key's panel (SecurityKeySheet.tsx): a PIN goes to the key only
 * within CTAP2's limits, 4 characters to 63 bytes of UTF-8.
 */

async function askPin() {
  await render(<SecurityKeySheet />);
  const session = openSecurityKeyPrompt();
  let answer: Promise<unknown> = Promise.resolve();
  await act(async () => {
    answer = session.ask({ step: "pin", wrong: false, retries: null });
  });
  // Jest has no layout: the sheet waits for its height before sliding in.
  await fireEvent(screen.getByTestId("security-key-sheet"), "layout", {
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } }
  });
  return { session, answer };
}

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
