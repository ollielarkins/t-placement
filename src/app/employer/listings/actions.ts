"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage, type DbError } from "@/lib/errors";
import { CHECK_FIELDS, formError, formValues, parseForm, type FormState } from "@/lib/forms";
import { listingRow, listingSchema } from "@/lib/listings/form";
import { isUuid } from "@/lib/listings/ids";
import { listingLink } from "@/lib/listings/links";
import { databaseToday, liveListingErrors } from "@/lib/listings/publish";
import { tooFewPlaces } from "@/lib/listings/words";
import { lookupPostcode } from "@/lib/postcodes";
import { createClient } from "@/lib/supabase/server";

// Everything an employer can do to a listing. Any member of the organisation may do all of
// it. The organisation always comes from the session, never from the form, and the
// listing's id (a hidden field) is treated like anything else a browser sends.

const NOT_FOUND = "We could not find that listing. It may have been deleted.";

// Where every change to a listing ends. The pages the browser has kept show the listing, the
// lists and the dashboard's numbers as they were; they are thrown away first, so the back
// button shows them as they now are.
function changedGoTo(href: Route): never {
  revalidatePath("/", "layout");
  redirect(href);
}

// The database's answer when a listing could not be saved.
function saveError(error: DbError, formData: FormData): FormState {
  // 23503: the route sent is not one of the routes in the database.
  if (error.code === "23503") {
    return { message: CHECK_FIELDS, fieldErrors: { route_id: "Choose a route from the list" }, values: formValues(formData) };
  }
  return formError(userMessage(error), formData);
}

// Saves a new listing. It is always a draft: the status column cannot be written by the app.
export async function createListing(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const parsed = parseForm(listingSchema, formData);
  if (parsed.state) return parsed.state;
  const answers = parsed.data;

  const supabase = await createClient();
  const coordinates = answers.postcode ? await lookupPostcode(answers.postcode) : null;
  const created = await supabase
    .from("listings")
    .insert({ employer_id: organisation.id, ...listingRow(answers, coordinates) })
    .select("id")
    .single();
  if (created.error) return saveError(created.error, formData);

  changedGoTo(listingLink(created.data.id, "listing-created"));
}

// Saves changes to a listing without touching its status. A live listing stays live, so the
// database checks it is still fit to be seen; a closed listing cannot be changed at all.
export async function saveListing(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const id = formData.get("listing_id");
  if (!isUuid(id)) return formError(NOT_FOUND, formData);
  const parsed = parseForm(listingSchema, formData);
  if (parsed.state) return parsed.state;
  const answers = parsed.data;

  const supabase = await createClient();
  const current = await supabase
    .from("listings")
    .select("id, status, closing_date")
    .eq("id", id)
    .eq("employer_id", organisation.id)
    .maybeSingle();
  if (current.error) return formError(userMessage(current.error), formData);
  if (!current.data) return formError(NOT_FOUND, formData);
  if (current.data.status === "closed") return formError("A closed listing cannot be changed.", formData);

  const fieldErrors =
    current.data.status === "live" ? liveListingErrors(answers, current.data.closing_date, databaseToday()) : {};
  // A listing that has been published may have students who accepted a place on it. The
  // database does not mind the number of places dropping below them; the pages would then
  // say "1 place, 2 filled", so it is refused here.
  if (current.data.status !== "draft") {
    const accepted = await supabase
      .from("applications")
      .select("id", { count: "exact", head: true })
      .eq("listing_id", id)
      .eq("status", "accepted");
    if (accepted.error) return formError(userMessage(accepted.error), formData);
    if (answers.places < (accepted.count ?? 0)) fieldErrors.places = tooFewPlaces(accepted.count ?? 0);
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { message: CHECK_FIELDS, fieldErrors, values: formValues(formData) };
  }

  // The organisation and "not closed" are part of the update itself, so a listing that was
  // closed, or was never ours, a moment ago is left alone. No rows back means nothing changed.
  const coordinates = answers.postcode ? await lookupPostcode(answers.postcode) : null;
  const saved = await supabase
    .from("listings")
    .update(listingRow(answers, coordinates))
    .eq("id", id)
    .eq("employer_id", organisation.id)
    .neq("status", "closed")
    .select("id");
  if (saved.error) return saveError(saved.error, formData);
  if (saved.data.length === 0) return formError(NOT_FOUND, formData);

  changedGoTo(listingLink(id, "listing-saved"));
}

// Every status change goes through set_listing_status, which decides whether the move is
// allowed (and, for going live, whether the listing and the organisation are ready).
async function changeStatus(
  organisationId: string,
  formData: FormData,
  status: "live" | "paused" | "closed",
  notice: string,
): Promise<FormState> {
  const id = formData.get("listing_id");
  if (!isUuid(id)) return formError(NOT_FOUND);

  const supabase = await createClient();
  // The database would refuse another organisation's listing too. Asking first means the
  // answer is the same "not found" whether or not that listing exists.
  const mine = await supabase.from("listings").select("id").eq("id", id).eq("employer_id", organisationId).maybeSingle();
  if (mine.error) return formError(userMessage(mine.error));
  if (!mine.data) return formError(NOT_FOUND);

  const { error } = await supabase.rpc("set_listing_status", { p_listing_id: id, p_status: status });
  if (error) return formError(userMessage(error));

  changedGoTo(listingLink(id, notice));
}

// Draft to live, or paused back to live.
export async function publishListing(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, "live", "listing-published");
}

export async function pauseListing(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, "paused", "listing-paused");
}

// Final: a closed listing cannot be reopened. The form for this is on its own page.
export async function closeListing(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  return changeStatus(organisation.id, formData, "closed", "listing-closed");
}

// Only a draft can be deleted. The database enforces that too; "draft" is part of the
// delete so that a listing published a moment ago is left alone.
export async function deleteListing(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation } = await requireEmployer();
  const id = formData.get("listing_id");
  if (!isUuid(id)) return formError(NOT_FOUND);

  const supabase = await createClient();
  const deleted = await supabase
    .from("listings")
    .delete()
    .eq("id", id)
    .eq("employer_id", organisation.id)
    .eq("status", "draft")
    .select("id");
  if (deleted.error) return formError(userMessage(deleted.error));
  if (deleted.data.length === 0) return formError("This listing could not be deleted. Only a draft can be deleted.");

  changedGoTo("/employer/listings?notice=listing-deleted");
}
