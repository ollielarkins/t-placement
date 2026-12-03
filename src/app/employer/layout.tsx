import { AppFrame, type NavItem } from "@/components/app-frame";
import { requireEmployer } from "@/lib/auth/session";

const NAV: NavItem[] = [
  { href: "/employer", label: "Dashboard", exact: true },
  { href: "/employer/organisation", label: "Organisation" },
];

const STATUS_BANNERS = {
  pending: "Your organisation is waiting to be verified. You can get placements ready, but students will not see them until we have checked your details.",
  rejected: "We could not verify your organisation.",
  suspended: "Your organisation is suspended and your placements are hidden from students.",
} as const;

// Everything under /employer is for members of an employer organisation.
export default async function EmployerLayout({ children }: LayoutProps<"/employer">) {
  const { user, organisation } = await requireEmployer();
  const banner = organisation.status === "verified" ? null : STATUS_BANNERS[organisation.status];
  return (
    <AppFrame
      nav={NAV}
      email={user.email}
      banner={
        banner ? (
          <p className="mx-auto max-w-5xl px-4 py-3 text-sm text-navy sm:px-6">
            <strong>{banner}</strong>
            {organisation.status_note ? ` Reason: ${organisation.status_note}` : null}
          </p>
        ) : null
      }
    >
      {children}
    </AppFrame>
  );
}
