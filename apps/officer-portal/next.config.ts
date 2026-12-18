import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Enable minimal standalone server bundle for Docker backup images while
  // keeping default output untouched for Vercel and local `next start`.
  ...(process.env.NEXT_OUTPUT_STANDALONE === "true"
    ? { output: "standalone" as const }
    : {}),
};

export default nextConfig;
