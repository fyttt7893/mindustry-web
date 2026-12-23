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

/**
 * W23-C (Issue 9): tab title + favicon — the desktop SDL window counterpart.
 * The static "Mindustry" title is the SdlConfig value from
 * DesktopLauncher.java L54 (`title = "Mindustry"`), set once at window
 * creation and never updated afterwards (the vanilla repo has zero setTitle
 * calls — menu and in-game are both "Mindustry"). The favicon is the window
 * icon (DesktopLauncher.java L113 `setWindowIcon(internal, "icons/icon.png")`
 * → public/favicon.png, core/assets/icons/icon.png downscaled to 32x32).
 * MindustryX mode (?mdtx=true) swaps both at runtime from
 * game/mindustry/ui/title-manager.ts.
 */
export const metadata: Metadata = {
  title: "Mindustry",
  description: "Mindustry — the tower-defense/factory game, 1:1 web port of the Java original.",
  keywords: ["Mindustry", "Anuken", "tower defense", "factory", "sandbox", "RTS"],
  authors: [{ name: "Anuken" }],
  icons: {
    icon: "/favicon.png",
  },
  openGraph: {
    title: "Mindustry",
    description: "Mindustry — the tower-defense/factory game, 1:1 web port of the Java original.",
    siteName: "Mindustry",
    images: ["/logo.png"],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Mindustry",
    description: "Mindustry — the tower-defense/factory game, 1:1 web port of the Java original.",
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
