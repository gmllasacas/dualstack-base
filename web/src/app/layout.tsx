import type { Metadata } from "next";
import { headers } from "next/headers";
import { Inter, JetBrains_Mono } from "next/font/google";
import { AppProviders } from "@/components/providers/app-providers";
import { getApiBaseUrl, resolveApiAssetUrl } from "@/lib/api/client";
import type { ApiEnvelope, PublicConfiguration } from "@/lib/api/types";
import { APP_LOCALE, messages } from "@/lib/i18n/messages";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/configuration/public`, {
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as ApiEnvelope<PublicConfiguration>;
      const title = json.data?.siteTitle || messages.appName;
      const icon = resolveApiAssetUrl(json.data?.siteIcon);
      return {
        title,
        description: "Full-stack decoupled management platform",
        ...(icon ? { icons: { icon } } : {}),
      };
    }
  } catch {
    // Fall back to static env title when API is offline (e.g. during build)
  }

  return {
    title: messages.appName,
    description: "Full-stack decoupled management platform",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang={APP_LOCALE}
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <AppProviders nonce={nonce}>{children}</AppProviders>
      </body>
    </html>
  );
}
