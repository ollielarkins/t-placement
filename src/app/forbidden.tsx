import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "You do not have access" };

export default function Forbidden() {
  return (
    <SimplePage title="You do not have access to this page">
      <p>If you think you should, ask the person who runs your organisation&apos;s account, or email us.</p>
      <p className="mt-6">
        <ButtonLink href="/">Go to your start page</ButtonLink>
      </p>
    </SimplePage>
  );
}
