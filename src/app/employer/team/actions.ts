"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { userMessage } from "@/lib/errors";
import { CHECK_FIELDS, formError, formValues, parseForm, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { inviteSchema, roleSchema } from "@/lib/team/forms";
import { teamHref } from "@/lib/team/links";

// What an organisation's admins do on the team pages: invite someone, cancel an invitation,
// change a colleague's role and remove a colleague. Anyone in the organisation can also
// leave it.
//
// Each action works out the organisation from who is signed in (requireEmployer), never
// from the form, and refuses anyone who is not one of its admins. The database checks
// again, and keeps two rules of its own: nobody changes their own role, and an organisation
// always has at least one admin. Its messages for those are shown as they are.

const ADMINS_ONLY = {
  invite: "Only your organisation's admins can invite people.",
  cancel: "Only your organisation's admins can cancel invitations.",
  role: "Only your organisation's admins can change roles.",
  remove: "Only your organisation's admins can remove people.",
};

// What the database says about the address itself. These are shown beside the box.
const ADDRESS_PROBLEMS = new Set([
  "Enter a valid email address.",
  "That person is already in your organisation.",
  "You have invited this address 5 times today. Try again tomorrow.",
]);

const INVITATION_GONE = "That invitation no longer exists. It may have been cancelled already.";
const NOT_IN_TEAM = "That person is not in your organisation.";
const NOBODY_REMOVED = "Nobody was removed. That person may have left already. Go back to the team and check.";

// Where every change to the team ends. The pages the browser has kept show the team, its
// invitations and the dashboard's first steps as they were; they are thrown away first, so
// the back button shows them as they now are.
function changedGoTo(href: Route): never {
  revalidatePath("/", "layout");
  redirect(href);
}

// Makes an invitation for one email address. No email is sent yet: the team page then
// shows the link for the admin to pass on. A new invitation to the same address replaces
// the old one, so only the newest link works.
export async function inviteSomeone(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.invite, formData);

  const parsed = parseForm(inviteSchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const invited = await supabase.rpc("invite_to_organisation", {
    p_organisation_id: organisation.id,
    p_email: parsed.data.email,
    // An employer organisation can only invite people as employers.
    p_user_role: "employer",
    p_membership_role: parsed.data.role,
  });
  if (invited.error) {
    const message = userMessage(invited.error);
    return ADDRESS_PROBLEMS.has(message)
      ? { message: CHECK_FIELDS, fieldErrors: { email: message }, values: formValues(formData) }
      : formError(message, formData);
  }

  changedGoTo(teamHref({ invited: invited.data }));
}

// Withdraws an invitation nobody has accepted, so its link stops working. The form is on a
// confirmation page of its own (invitations/[id]/cancel).
export async function cancelInvitation(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.cancel);

  const invitationId = formData.get("invitation_id");
  if (!isUuid(invitationId)) return formError(INVITATION_GONE);

  // It has to be one of this organisation's invitations. Asked directly, the database
  // would answer differently for another organisation's invitation than for none at all.
  const supabase = await createClient();
  const found = await supabase
    .from("invitations")
    .select("id")
    .eq("id", invitationId)
    .eq("organisation_id", organisation.id)
    .maybeSingle();
  if (found.error) return formError(userMessage(found.error));
  if (!found.data) return formError(INVITATION_GONE);

  const { error } = await supabase.rpc("cancel_invitation", { p_invitation_id: invitationId });
  if (error) return formError(userMessage(error));

  changedGoTo(teamHref({ notice: "invitation-cancelled" }));
}

// Makes a colleague an admin or a plain member. The database refuses a change to your own
// role and a change that would leave the organisation with no admin.
export async function changeRole(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.role, formData);

  const userId = formData.get("user_id");
  if (!isUuid(userId)) return formError(NOT_IN_TEAM, formData);

  const parsed = parseForm(roleSchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_membership_role", {
    p_organisation_id: organisation.id,
    p_user_id: userId,
    p_role: parsed.data.role,
  });
  if (error) return formError(userMessage(error), formData);

  changedGoTo(teamHref({ notice: "role-saved" }));
}

// Removes a colleague from the organisation. Their account stays, with no organisation.
// The form is on a confirmation page of its own (members/[id]/remove).
export async function removeMember(_state: FormState, formData: FormData): Promise<FormState> {
  const { user, organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY.remove);

  const userId = formData.get("user_id");
  if (!isUuid(userId)) return formError(NOBODY_REMOVED);
  // The database quietly removes nothing when someone tries this, so it is said here.
  if (userId === user.id) return formError("You cannot remove yourself. Ask another admin to remove you.");

  // The database lets an organisation's admins remove its other members and nobody else:
  // for anyone else this deletes nothing and gives no error, so the rows are counted.
  const supabase = await createClient();
  const removed = await supabase
    .from("memberships")
    .delete()
    .eq("organisation_id", organisation.id)
    .eq("user_id", userId)
    .select("user_id");
  if (removed.error) return formError(userMessage(removed.error));
  if (removed.data.length === 0) return formError(NOBODY_REMOVED);

  changedGoTo(teamHref({ notice: "member-removed" }));
}

// Takes the signed-in person out of their organisation. Their account stays, with no
// organisation and no role, so they can join another or set one up. What they did for the
// organisation stays with it. The database refuses the organisation's only admin, with a
// message of its own. The form is on a confirmation page of its own (leave).
export async function leaveOrganisation(): Promise<FormState> {
  const { organisation } = await requireEmployer();

  const supabase = await createClient();
  const { error } = await supabase.rpc("leave_organisation", { p_organisation_id: organisation.id });
  if (error) return formError(userMessage(error));

  changedGoTo("/get-started?notice=organisation-left" as Route);
}
