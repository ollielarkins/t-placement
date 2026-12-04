import { z } from "zod";
import { ROLES } from "./roles";

// The questions on the team pages: who to invite, and which role someone should have.

const roleField = z.enum(ROLES, "Choose a role");

// The database checks the address again, trims it and stores it in lower case.
export const inviteSchema = z.object({
  email: z
    .string("Enter their email address")
    .min(1, "Enter their email address")
    .max(254, "Enter a shorter email address")
    .pipe(z.email("Enter an email address in the correct format, like name@example.com")),
  role: roleField,
});

export const roleSchema = z.object({ role: roleField });
