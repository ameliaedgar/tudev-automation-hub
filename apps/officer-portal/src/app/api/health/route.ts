import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { runSystemHealthChecks } from "@/lib/google";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const report = await runSystemHealthChecks();
  return NextResponse.json(report);
}
