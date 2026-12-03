import type { TFunction } from "i18next";

import {
  CHECKOUT_SPEC_URL,
  INTEGRATION_KEY_ENV,
  SDK_LANGUAGES,
  sourceCodeUrl
} from "@/config/integration-catalog";

/**
 * The prompt of "Add bitcoin payments to my app or service", in the app's language: what the
 * merchant's coding agent (Claude Code, Cursor, Codex…) is asked to do in their project. A fixed
 * text for each language, with what it names the same in all of them: each published SDK of the
 * catalogue, in its order (its language, its package's name, its repository: an SDK published
 * later joins it without a translation), the environment variable the SDKs read the key from, and
 * the protocol. Never the key: the prompt is copied before the key exists.
 */
export function agentPrompt(t: TFunction): string {
  const sdks = SDK_LANGUAGES.flatMap(({ id, name, package: published }) => {
    const repository = sourceCodeUrl(id);
    return published && repository ? [`   - ${name}: ${published.name} — ${repository}`] : [];
  }).join("\n");
  return t("integrations.agent.prompt", {
    sdks,
    envVar: INTEGRATION_KEY_ENV,
    spec: CHECKOUT_SPEC_URL
  });
}
