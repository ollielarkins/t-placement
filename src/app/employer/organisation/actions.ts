"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { organisationSchema } from "@/lib/organisation-form";
import { isOnHold, ON_HOLD_DETAILS } from "@/lib/organisations/hold";
import { lookupPostcode } from "@/lib/postcodes";
import { createClient } from "@/lib/supabase/server";

const ADMINS_ONLY = "Only your organisation's admins can change these details.";

// Saves the organisation's details. The database allows this for the organisation's admins
// only. For anyone else the update quietly changes nothing, so the count of rows changed
// is checked rather than trusting the lack of an error.
export async function saveOrganisation(_state: FormState, formData: FormData): Promise<FormState> {
  const { organisation, isOrganisationAdmin } = await requireEmployer();
  if (!isOrganisationAdmin) return formError(ADMINS_ONLY, formData);
  // The database refuses this too, in the same words.
  if (isOnHold(organisation)) return formError(ON_HOLD_DETAILS, formData);

  // Once we have verified an organisation, its name and registration numbers are fixed.
  // The form does not show them then, and whatever is sent for them is ignored.
  const locked = organisation.status === "verified" || organisation.status === "suspended";
  const parsed = parseForm(organisationSchema, locked ? withFixedIdentity(formData, organisation.name) : formData);
  if (parsed.state) return parsed.state;
  const answers = parsed.data;

  const supabase = await createClient();
  const coordinates = await lookupPostcode(answers.postcode);
  const savedOrganisation = await supabase
    .from("organisations")
    .update({
      ...(locked ? {} : { name: answers.name }),
      address_line1: answers.address_line1,
      town: answers.town,
      postcode: answers.postcode,
      region: answers.region,
      website: answers.website,
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
    })
    .eq("id", organisation.id)
    .select("id");
  if (savedOrganisation.error) return formError(userMessage(savedOrganisation.error), formData);
  if (savedOrganisation.data.length === 0) return formError(ADMINS_ONLY, formData);

  const savedEmployer = await supabase
    .from("employers")
    .update({
      sector: answers.sector,
      size_band: answers.size_band,
      ...(locked
        ? {}
        : { companies_house_number: answers.companies_house_number, charity_number: answers.charity_number }),
    })
    .eq("organisation_id", organisation.id)
    .select("organisation_id");
  if (savedEmployer.error) return formError(userMessage(savedEmployer.error), formData);
  if (savedEmployer.data.length === 0) return formError(ADMINS_ONLY, formData);

  // The organisation's name is in the header of every page, and the browser keeps pages to
  // show again when someone goes back. They are thrown away, so they are read afresh.
  revalidatePath("/", "layout");
  redirect("/employer/organisation?notice=organisation-saved");
}

function withFixedIdentity(formData: FormData, name: string): FormData {
  const copy = new FormData();
  for (const [key, value] of formData.entries()) copy.append(key, value);
  copy.set("name", name);
  copy.delete("companies_house_number");
  copy.delete("charity_number");
  return copy;
}
