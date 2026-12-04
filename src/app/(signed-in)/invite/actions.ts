"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { afterJoining, invitationPageExplains, inviteHref, joinRefusal, tokenFrom } from "@/lib/team/joining";

// Joins the organisation an invitation offers. The form is on the invitation page
// (/invite) and on "get started", and carries nothing but the invitation's token.
//
// The database decides everything, in one step: the invitation must still be open, it must
// have been sent to the address this person signs in with, and their account must be free
// to join.
export async function joinOrganisation(_state: FormState, formData: FormData): Promise<FormState> {
  await requireUser();

  // A token that is not shaped like one gets the same answer as one nobody ever issued.
  const token = tokenFrom(formData.get("token"));
  if (!token) redirect(inviteHref(null));

  const supabase = await createClient();
  const joined = await supabase.rpc("accept_invitation", { p_token: token });
  if (joined.error) {
    const message = userMessage(joined.error);
    // The invitation has gone or was sent to someone else: its page says so, with and
    // without JavaScript, wherever the button was pressed.
    if (invitationPageExplains(message)) redirect(inviteHref(token));
    return formError(joinRefusal(message));
  }

  // The person now belongs to an organisation, so the menu and every page they have
  // already looked at are out of date.
  revalidatePath("/", "layout");
  redirect(afterJoining(joined.data));
}
