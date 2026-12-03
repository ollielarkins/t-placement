import "server-only";
import { getClient } from "@/lib/auth/session";
import { rowOf } from "@/lib/errors";

// The full record of an employer organisation: the organisation row and the employer
// details that go with it. Row-level security only returns it to members and admins.
export async function getEmployerOrganisation(organisationId: string) {
  const supabase = await getClient();
  return rowOf(
    await supabase
      .from("organisations")
      .select(
        "id, name, address_line1, address_line2, town, postcode, region, website, status, status_note, employer:employers(sector, size_band, companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email, safeguarding_lead_phone, insurance_expires_on, risk_assessment_on)",
      )
      .eq("id", organisationId)
      .maybeSingle(),
    "Reading your organisation",
  );
}
