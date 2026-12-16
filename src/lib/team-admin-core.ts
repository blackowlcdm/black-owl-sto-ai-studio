// Pure helpers for adding an operator. No server imports, so the browser form
// can share the password rules and the tests can drive the flow with fakes.

export const DISPLAY_NAME_MAX = 80;
export const PASSWORD_MIN = 12;
// bcrypt, used by Supabase Auth, ignores bytes past 72.
export const PASSWORD_MAX_BYTES = 72;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARACTERS = /\p{Cc}/u;
const PASSWORD_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_!@#%";

export type OperatorInput = {
  displayName: string;
  email: string;
  password: string;
};

export type ParsedOperatorInput = OperatorInput | { error: string };

export function parseOperatorInput(values: {
  displayName: unknown;
  email: unknown;
  password: unknown;
}): ParsedOperatorInput {
  if (typeof values.displayName !== "string" || typeof values.email !== "string" || typeof values.password !== "string") {
    return { error: "Fill in the name, email, and temporary password." };
  }

  const displayName = values.displayName.trim();
  const nameLength = Array.from(displayName).length;
  if (nameLength < 1 || nameLength > DISPLAY_NAME_MAX || CONTROL_CHARACTERS.test(displayName)) {
    return { error: `Display name must be 1 to ${DISPLAY_NAME_MAX} characters.` };
  }

  const email = values.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { error: "Enter a valid email address." };
  }

  const passwordError = checkTemporaryPassword(values.password);
  if (passwordError) {
    return { error: passwordError };
  }

  return { displayName, email, password: values.password };
}

export function checkTemporaryPassword(password: string): string | null {
  if (Array.from(password).length < PASSWORD_MIN) {
    return `The temporary password must be at least ${PASSWORD_MIN} characters.`;
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return `The temporary password must be at most ${PASSWORD_MAX_BYTES} bytes.`;
  }
  if (/\s/.test(password)) {
    return "The temporary password cannot contain spaces.";
  }
  return null;
}

/** A random 20-character password from the Web Crypto source. */
export function generateTemporaryPassword(
  getRandomValues: (array: Uint32Array) => Uint32Array = (array) => crypto.getRandomValues(array),
): string {
  const length = 20;
  // Rejection sampling keeps every character equally likely.
  const limit = Math.floor(0x1_0000_0000 / PASSWORD_ALPHABET.length) * PASSWORD_ALPHABET.length;
  let password = "";
  while (password.length < length) {
    for (const value of getRandomValues(new Uint32Array(length))) {
      if (value < limit && password.length < length) {
        password += PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length];
      }
    }
  }
  return password;
}

export type CreateAuthUserResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "exists" | "weak_password" | "failed" };

export type ProvisionDependencies = {
  /** Creates a confirmed Auth account through the trusted Auth admin API. */
  createAuthUser: (input: OperatorInput) => Promise<CreateAuthUserResult>;
  /** Gives the account an operator profile through the administrator's session. */
  provisionProfile: (userId: string, displayName: string) => Promise<{ ok: true } | { ok: false; code: string | null }>;
  /** Removes an Auth account this flow just created. */
  deleteAuthUser: (userId: string) => Promise<boolean>;
};

export type ProvisionResult =
  | { ok: true; userId: string }
  | { ok: false; error: string };

export async function provisionOperator(
  deps: ProvisionDependencies,
  input: OperatorInput,
): Promise<ProvisionResult> {
  const created = await deps.createAuthUser(input);
  if (!created.ok) {
    return {
      ok: false,
      error: created.reason === "exists"
        ? "An account with this email already exists."
        : created.reason === "weak_password"
          ? "Supabase rejected the temporary password as too weak. Generate a new one."
          : "The account could not be created. Nothing was saved; try again.",
    };
  }

  const profile = await deps.provisionProfile(created.userId, input.displayName);
  if (profile.ok) {
    return { ok: true, userId: created.userId };
  }

  // Do not leave a sign-in account without a profile behind.
  const removed = await deps.deleteAuthUser(created.userId);
  if (!removed) {
    return {
      ok: false,
      error: "The operator profile could not be created, and the new sign-in account could not be removed. Ask a database owner to delete it in Supabase Authentication.",
    };
  }
  return {
    ok: false,
    error: profile.code === "42501"
      ? "Only active administrators can add operators."
      : "The operator profile could not be created. Nothing was saved; try again.",
  };
}
