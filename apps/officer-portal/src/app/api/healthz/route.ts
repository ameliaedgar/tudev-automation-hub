import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Lightweight unauthenticated liveness probe for Docker HEALTHCHECK and
 * reverse proxies (e.g., Nginx Proxy Manager on Akamai Cloud).
 * Full diagnostics remain authenticated at /api/health.
 */
export function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "tudev-officer-portal",
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
