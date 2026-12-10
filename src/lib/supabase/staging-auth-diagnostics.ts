type StagingAuthDiagnosticEnvironment = {
  VERCEL_ENV?: string;
  VERCEL_GIT_COMMIT_REF?: string;
};

export type StagingAuthDiagnostic = {
  name: string;
  message: string;
  stack: string | null;
};

function redactDiagnosticText(value: string) {
  return value
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'<>]+/gi, "[REDACTED_URL]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z\d_-]+\.[A-Za-z\d_-]+\.[A-Za-z\d_-]+\b/g, "[REDACTED_TOKEN]")
    .replace(
      /\b(password|secret|token|api[_-]?key|authorization|cookie)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1$2[REDACTED]",
    )
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[REDACTED_ID]");
}

export function getStagingAuthDiagnostic(
  error: unknown,
  environment: StagingAuthDiagnosticEnvironment,
): StagingAuthDiagnostic | null {
  if (environment.VERCEL_ENV !== "preview" || environment.VERCEL_GIT_COMMIT_REF !== "staging") {
    return null;
  }

  const diagnosticError = error instanceof Error ? error : new Error(String(error));
  return {
    name: redactDiagnosticText(diagnosticError.name),
    message: redactDiagnosticText(diagnosticError.message),
    stack: diagnosticError.stack ? redactDiagnosticText(diagnosticError.stack) : null,
  };
}
