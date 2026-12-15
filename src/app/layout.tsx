import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";
import { AppShell } from "@/components/layout/app-shell";
import { getAuthState } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { PREVIEW_PROFILE } from "@/lib/development-preview-data";
import { site } from "@/lib/site";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: site.name,
    template: `%s · ${site.name}`,
  },
  description: site.description,
  robots: {
    index: false,
    follow: false,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const previewMode = await isDevelopmentPreview();
  const viewerRole = previewMode ? PREVIEW_PROFILE.role : await resolveViewerRole();

  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full font-sans">
        <AppShell previewMode={previewMode} viewerRole={viewerRole}>{children}</AppShell>
      </body>
    </html>
  );
}

/** Navigation hint only; pages and server actions enforce access themselves. */
async function resolveViewerRole() {
  try {
    const state = await getAuthState();
    return state.status === "authenticated" ? state.context.role : null;
  } catch {
    return null;
  }
}
