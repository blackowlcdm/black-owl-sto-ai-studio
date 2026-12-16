import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import {
  getSupabaseConfig,
  MissingSupabaseConfigError,
} from "@/lib/supabase/env";
import { getStagingAuthDiagnostic } from "@/lib/supabase/staging-auth-diagnostics";
import {
  DEVELOPMENT_PREVIEW_COOKIE,
  isDevelopmentPreviewEnabled,
} from "@/lib/development-preview-shared";

export async function proxy(request: NextRequest) {
  if (
    isDevelopmentPreviewEnabled(
      process.env.NODE_ENV,
      request.cookies.get(DEVELOPMENT_PREVIEW_COOKIE)?.value,
    )
  ) {
    const response = NextResponse.next({ request });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  if (request.nextUrl.pathname.replace(/\/$/, "") === "/login") {
    return NextResponse.next();
  }

  let config: ReturnType<typeof getSupabaseConfig>;
  try {
    config = getSupabaseConfig();
  } catch (error) {
    if (error instanceof MissingSupabaseConfigError) {
      const diagnostic = getStagingAuthDiagnostic(error, {
        VERCEL_ENV: process.env.VERCEL_ENV,
        VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
      });
      if (diagnostic) {
        console.error("[auth] Supabase configuration is unavailable in staging preview.", diagnostic);
      }

      return new NextResponse(
        "Authentication is temporarily unavailable. Please contact an administrator.",
        {
          status: 503,
          headers: {
            "Cache-Control": "private, no-store",
            Pragma: "no-cache",
            Expires: "0",
          },
        },
      );
    }

    throw error;
  }

  const { url, publishableKey } = config;
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });

        Object.entries(headers).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  await supabase.auth.getClaims();

  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
