import type { NextConfig } from "next";

// W22 Task 0.2: dual-build support.
// - default:      output "standalone"  -> self-contained .next/standalone/server.js bundle
// - BUILD_MODE=export: output "export" -> static site in out/ (any static host)
// Next.js disallows both outputs in one build, so CI runs two builds.
const isStaticExport = process.env.BUILD_MODE === "export";

const nextConfig: NextConfig = {
  ...(isStaticExport ? { output: "export" as const } : { output: "standalone" as const }),
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
