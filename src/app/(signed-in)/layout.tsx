import type { ReactNode } from "react";
import { SignedInFrame } from "@/components/signed-in-frame";

// Pages every signed-in person can use, whatever their role: account, notifications,
// invitations and the first steps after signing up.
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return <SignedInFrame>{children}</SignedInFrame>;
}
