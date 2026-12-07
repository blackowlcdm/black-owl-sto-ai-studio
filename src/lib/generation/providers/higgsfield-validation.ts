import "server-only";

import { resolveHiggsfieldCredentialConfig } from "./higgsfield-config";
import {
  validateHiggsfieldCredentials as validate,
  type HiggsfieldCredentialValidation,
} from "./higgsfield-validation-core";

export type HiggsfieldReadinessCheck =
  | HiggsfieldCredentialValidation
  | { status: "missing_credentials"; message: "Set HF_CREDENTIALS as key-id:key-secret in the server environment." }
  | { status: "invalid_configuration"; message: "HF_CREDENTIALS must use key-id:key-secret format." };

/** Checks credentials with the documented estimate operation; it never submits generation. */
export async function checkHiggsfieldReadiness(): Promise<HiggsfieldReadinessCheck> {
  const configuration = resolveHiggsfieldCredentialConfig(process.env);
  if (!configuration.ok) {
    return configuration.error === "missing_credentials"
      ? {
          status: "missing_credentials",
          message: "Set HF_CREDENTIALS as key-id:key-secret in the server environment.",
        }
      : {
          status: "invalid_configuration",
          message: "HF_CREDENTIALS must use key-id:key-secret format.",
        };
  }

  return validate(configuration.value.credentials);
}
