import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot } from "@/lib/google";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const snapshot = await getOpsSnapshot();
    return NextResponse.json(snapshot);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load operations snapshot" },
      { status: 500 }
    );
  }
}
