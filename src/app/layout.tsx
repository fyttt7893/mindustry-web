import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/**
 * W15-M0 (W14-R4 plan item 1 / R7): without a viewport meta, mobile browsers
 * lay the page out at a ~800-980px fallback width instead of the device
 * width — the whole game rendered at ~1/3 scale on phones. Next.js App
 * Router generates `<meta name="viewport">` from this export.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // W19-B3 (R4 safe insets): `env(safe-area-inset-*)` reports 0 unless the
  // page extends under the notch — Java Mindustry is a native edge-to-edge
  // app, so cover mode + scene margins (ui/safemargins.ts, Java UI.java
  // L257-273) is the 1:1 behavior. Non-notched/desktop displays: no change.
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Mindustry v159.7 — Web Port",
  description: "Modern Next.js scaffold optimized for AI-powered development with Z.ai. Built with TypeScript, Tailwind CSS, and shadcn/ui.",
  keywords: ["Z.ai", "Next.js", "TypeScript", "Tailwind CSS", "shadcn/ui", "AI development", "React"],
  authors: [{ name: "Z.ai Team" }],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
  openGraph: {
    title: "Z.ai Code Scaffold",
    description: "AI-powered development with modern React stack",
    url: "https://chat.z.ai",
    siteName: "Z.ai",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Z.ai Code Scaffold",
    description: "AI-powered development with modern React stack",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
