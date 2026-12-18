import { redirect } from "next/navigation";
import { Lock, ShieldCheck } from "lucide-react";
import { getPortalUser, signIn } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getPortalUser();
  if (user) redirect("/");

  const params = await searchParams;
  const isAccessDenied = params?.error === "AccessDenied";

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            TD
          </div>
          <div>
            <div className="brand-title">TU Dev • Temple University</div>
            <div className="brand-sub">Officer Operations Portal</div>
          </div>
        </div>

        <h1>Sign in to Officer Portal</h1>
        <p>
          Access the TUDev Master Schedule, 25Live 10-day room guardrails, STARS coverage tracker,
          and officer handoff diagnostics.
        </p>

        {isAccessDenied && (
          <div
            role="alert"
            style={{
              padding: "11px 13px",
              borderRadius: 8,
              background: "var(--danger-bg)",
              border: "1px solid var(--danger-border)",
              color: "var(--danger-text)",
              fontSize: 13,
              marginBottom: 16,
            }}
          >
            <strong>Not on the active officer roster.</strong> Ask the TUDev President to add your
            email to the <span className="mono">Roster_Defaults</span> tab in the Master Ops Sheet.
          </div>
        )}

        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: "/" });
          }}
        >
          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%", padding: "11px 16px", fontSize: 14 }}
            id="google-signin-btn"
          >
            <Lock size={15} />
            <span>Sign in with Google</span>
          </button>
        </form>

        <div className="login-note">
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginBottom: 4 }}>
            <ShieldCheck size={14} style={{ color: "var(--cherry)" }} />
            <span>Handoff-Safe Dynamic Access</span>
          </div>
          Access is verified live against the <span className="mono">Roster_Defaults</span> tab of
          the Master Ops Sheet (plus <span className="mono">tudev-ops@example.com</span>). Annual
          officer transitions take 3 cell edits with zero code redeploys.
        </div>
      </div>
    </div>
  );
}
