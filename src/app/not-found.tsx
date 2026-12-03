import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <SimplePage title="Page not found">
      <p>Check the address, or go back and try the link again.</p>
      <p className="mt-6">
        <ButtonLink href="/">Go to the start page</ButtonLink>
      </p>
    </SimplePage>
  );
}
