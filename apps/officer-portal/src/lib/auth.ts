import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { fetchAuthorizedRosterEmails } from "./google";
import { DEFAULT_SUPER_ADMINS, evaluateOfficerAccess, isDemoModeEnabled } from "./guardrails";
import type { PortalUser } from "./types";

function getSuperAdminEmails(): string[] {
  const extra = (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  return [...DEFAULT_SUPER_ADMINS, ...extra];
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : [],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ user }) {
      try {
        const rosterEmails = await fetchAuthorizedRosterEmails();
        return evaluateOfficerAccess(user.email, rosterEmails, getSuperAdminEmails());
      } catch {
        // Fallback: allow club super-admin email even if Sheets API is temporarily unreachable
        return evaluateOfficerAccess(user.email, [], getSuperAdminEmails());
      }
    },
  },
});

export async function getPortalUser(): Promise<PortalUser | null> {
  if (isDemoModeEnabled()) {
    return {
      name: "Alex Rivera",
      email: "tua00001@temple.edu",
      role: "President (Local Preview)",
      isDemo: true,
    };
  }

  const session = await auth();
  if (!session?.user?.email) return null;

  return {
    name: session.user.name || session.user.email.split("@")[0],
    email: session.user.email,
    role: session.user.email.toLowerCase() === "tudev-ops@example.com" ? "Club Admin" : "TUDev Officer",
    isDemo: false,
  };
}
