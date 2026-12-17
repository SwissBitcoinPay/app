/**
 * A fake Stripe key for the tests (`<kind>_<mode>_<body>`), assembled when the tests run: the
 * repository holds no text of a Stripe key's format, which secret scanners take for a real key
 * (GitHub's push protection refuses a push carrying one). It opens no account: the fake Stripe API
 * (jest/stripe-api.ts) answers only for the keys a test adds.
 */
export function fakeStripeKey(
  kind: "rk" | "sk" | "pk",
  mode: "live" | "test",
  body: string
): string {
  return [kind, mode, body].join("_");
}
