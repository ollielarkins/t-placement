import { redirect } from "next/navigation";
import { getMembership, getProfile, getSessionUser, homeFor } from "@/lib/auth/session";

// The front door. Signed-in people go to their own area; everyone else goes to sign in.
// (The public pages of tplacement.co.uk are not part of this app yet.)
export default async function StartPage() {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  const [profile, membership] = await Promise.all([getProfile(), getMembership()]);
  redirect(homeFor(profile?.role ?? null, Boolean(membership)));
}
