import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { fetchWorkshopPlanningDoc } from "@/lib/google";

export async function GET(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const docId = searchParams.get("docId") || undefined;

  try {
    const doc = await fetchWorkshopPlanningDoc(docId);
    return NextResponse.json({ ok: true, doc });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load Workshop Planning Doc" },
      { status: 500 }
    );
  }
}
