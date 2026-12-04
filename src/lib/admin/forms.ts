import { z } from "zod";
import { dateField } from "@/lib/documents/forms";
import { todayInLondon } from "@/lib/format";
import { readable } from "@/lib/validation";

// The questions on T-Placement's own pages.

export const REASON_MAX = 1000;

// Why an employer is being rejected or suspended. The employer reads it. A browser sends
// each line break as two characters, so they are put back to one before the length is
// counted: the box on the page and this check then agree on what 1,000 characters is.
export const reasonSchema = z.object({
  reason: z
    .string("Give a reason")
    .transform((reason) => reason.replace(/\r\n?/g, "\n"))
    .pipe(
      z
        .string()
        .min(1, "Give a reason")
        .max(REASON_MAX, "Give a shorter reason, 1,000 characters or fewer")
        .refine(...readable("Give a reason")),
    ),
});

// The tick box on the verify form: the admin says they have done the checking.
export const verifyConfirmSchema = z.object({
  confirm: z.literal("on", "Tick the box to confirm you have checked this employer"),
});

// The date insurance runs out, as the admin read it on the certificate. The employer's own
// date is offered and can be corrected. Insurance can be checked on its last day, which is
// how the database counts too.
export const insuranceCheckSchema = (today: string = todayInLondon()) =>
  z.object({
    expires_on: dateField("Enter the date the insurance runs out, like 31/12/2027").refine((date) => date >= today, {
      message: "This date has passed. Insurance that has run out cannot be marked as checked.",
    }),
  });
