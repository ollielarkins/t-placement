"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { organisationSchema } from "@/lib/organisation-form";
import { lookupPostcode } from "@/lib/postcodes";
import { createClient } from "@/lib/supabase/server";

// Sets up an employer organisation with the person as its first admin. The database
// function does the work in one step and decides whether this account is allowed to.
export async function createOrganisation(_state: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = parseForm(organisationSchema, formData);
  if (parsed.state) return parsed.state;
  const answers = parsed.data;

  const supabase = await createClient();
  const created = await supabase.rpc("create_employer_organisation", {
    p_name: answers.name,
    p_postcode: answers.postcode,
    p_region: answers.region,
    p_address_line1: answers.address_line1,
    p_town: answers.town,
    p_website: answers.website ?? undefined,
    p_sector: answers.sector ?? undefined,
    p_size_band: answers.size_band ?? undefined,
    p_companies_house_number: answers.companies_house_number ?? undefined,
    p_charity_number: answers.charity_number ?? undefined,
  });
  if (created.error) return formError(userMessage(created.error), formData);

  // Map coordinates are a bonus: the organisation exists whether or not this works.
  const coordinates = await lookupPostcode(answers.postcode);
  if (coordinates) {
    await supabase.from("organisations").update(coordinates).eq("id", created.data);
  }

  // The person now belongs to an organisation, so the menu and every page they have
  // already looked at are out of date.
  revalidatePath("/", "layout");
  redirect("/employer?notice=organisation-created");
}
