import "server-only";

import {
  createHiggsfieldClient,
  type HiggsfieldClient,
} from "@higgsfield/client/v2";
import { resolveHiggsfieldCredentialConfig } from "./higgsfield-config";

let client: HiggsfieldClient | undefined;

export function getHiggsfieldClient(): HiggsfieldClient | null {
  const configuration = resolveHiggsfieldCredentialConfig(process.env);
  if (!configuration.ok && configuration.error === "missing_credentials") {
    return null;
  }
  if (!configuration.ok) {
    throw new Error("HF_CREDENTIALS must use key-id:key-secret format.");
  }

  if (!client) {
    client = createHiggsfieldClient({ credentials: configuration.value.credentials });
  }

  return client;
}
