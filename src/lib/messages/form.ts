import { z } from "zod";
import { characters, plainNewlines } from "@/lib/listings/form";
import { isBlank } from "@/lib/validation";

// The database takes a message of 1 to 5,000 characters.
export const MESSAGE_MAX = 5000;

export const messageSchema = z.object({
  body: z
    .string("Write a message")
    .transform(plainNewlines)
    .superRefine((value, context) => {
      const length = characters(value);
      if (isBlank(value)) context.addIssue({ code: "custom", message: "Write a message" });
      else if (length > MESSAGE_MAX) {
        context.addIssue({ code: "custom", message: "Write a shorter message, 5,000 characters or fewer" });
      }
    }),
});

// One person can send this many messages in a minute before being asked to slow down.
// It is a courtesy limit against a stuck key or a flood. The database has a limit of its
// own (10 in one clock minute, 500 in a day), which is the one that holds.
export const MESSAGES_A_MINUTE = 10;
