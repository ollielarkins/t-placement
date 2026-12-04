"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getMembership, requireUser } from "@/lib/auth/session";
import { authMessage, userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { isOnHold, ON_HOLD_NAME } from "@/lib/organisations/hold";
import { createClient } from "@/lib/supabase/server";
import { fullNameField, newPasswordField, optionalText } from "@/lib/validation";

const detailsSchema = z.object({
  full_name: fullNameField,
  preferred_name: optionalText(100, "Enter a shorter name, 100 characters or fewer"),
});

export async function saveMyDetails(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(detailsSchema, formData);
  if (parsed.state) return parsed.state;
  // The database refuses this too, in the same words, unless the name is the same as before.
  const membership = await getMembership();
  if (membership && isOnHold(membership.organisation)) return formError(ON_HOLD_NAME, formData);

  const supabase = await createClient();
  const saved = await supabase.from("profiles").update(parsed.data).eq("id", user.id).select("id");
  if (saved.error) return formError(userMessage(saved.error), formData);
  if (saved.data.length === 0) return formError(userMessage(null), formData);

  // Other pages greet the person by name, and the browser keeps pages to show again when
  // someone goes back. They are thrown away, so they are read afresh.
  revalidatePath("/", "layout");
  redirect("/account?notice=details-saved");
}

const passwordSchema = z.object({
  current_password: z.string().min(1, "Enter your current password"),
  password: newPasswordField,
});

// Changing the password while signed in asks for the current one, so someone who finds a
// computer left signed in cannot lock the owner out.
export async function changePassword(_state: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const secret = ["current_password", "password"];
  const parsed = parseForm(passwordSchema, formData, { secret });
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser(parsed.data);
  if (error) {
    const field = error.code === "current_password_invalid" || error.code === "current_password_required";
    return field
      ? { message: authMessage(error), fieldErrors: { current_password: authMessage(error) } }
      : formError(authMessage(error), formData, secret);
  }

  await supabase.auth.signOut({ scope: "others" });
  redirect("/account?notice=password-saved");
}
