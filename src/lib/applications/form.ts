import { z } from "zod";
import { characters, plainNewlines } from "@/lib/listings/form";
import { isBlank } from "@/lib/validation";

export const REASON_MAX = 1000;

// The reason an application was not successful, or an offer was withdrawn. The database
// insists on one, and the student reads it word for word.
export const notSuccessfulSchema = z.object({
  reason: z
    .string("Give the student a reason")
    .transform(plainNewlines)
    .superRefine((value, context) => {
      const length = characters(value);
      if (isBlank(value)) context.addIssue({ code: "custom", message: "Give the student a reason" });
      else if (length > REASON_MAX) {
        context.addIssue({ code: "custom", message: "Write a shorter reason, 1,000 characters or fewer" });
      }
    }),
});
