"use server";

import { redirect } from "next/navigation";
import { requireEmployer } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { isUuid } from "@/lib/listings/ids";
import { concernSchema, REPORTS_AT_ONCE, SAME_REPORT_MINUTES } from "@/lib/placements/form";
import { reportConcernLink } from "@/lib/placements/links";
import { CALL_999 } from "@/lib/placements/words";
import { createClient } from "@/lib/supabase/server";

const NOT_FOUND = "We could not find that placement.";
// Someone whose report did not go through must not be left thinking that it did.
const NOT_SENT = `Your report was not sent. Try again in a moment. ${CALL_999}`;
// The report was stored but could not be read back to show it.
const NOT_SHOWN = `Your report was sent, but we could not show it. Send the form again to see it: it will not be sent twice. ${CALL_999}`;

// Sends a concern about a placement to T-Placement (and, through the database, to the
// student's college). Any member of the organisation may, about any of its placements,
// whatever the placement's status.
//
// The form says which placement (a hidden field), what kind of concern and what happened.
// Who raised it is set by the database from the session, never by the form.
export async function reportConcern(_state: FormState, formData: FormData): Promise<FormState> {
  const { user, organisation } = await requireEmployer();
  const placementId = formData.get("placement_id");
  if (!isUuid(placementId)) return formError(NOT_FOUND, formData);
  const parsed = parseForm(concernSchema, formData);
  if (parsed.state) return parsed.state;
  const { category, body } = parsed.data;

  const supabase = await createClient();
  // The placement has to be this organisation's. The database only checks that the person
  // can see it; asking first gives the same answer whether or not the placement exists.
  const mine = await supabase
    .from("placements")
    .select("id")
    .eq("id", placementId)
    .eq("employer_id", organisation.id)
    .maybeSingle();
  if (mine.error) return formError(userMessage(mine.error, NOT_SENT), formData);
  if (!mine.data) return formError(NOT_FOUND, formData);

  // What this person has sent in the last few minutes. People can read back their own reports,
  // through the database function concerns() (nobody reads the reports table itself). PostgREST
  // orders a function's rows only by a column that is selected, so created_at is selected.
  const recent = await supabase
    .rpc("concerns")
    .select("id, placement_id, category, body, created_at")
    .eq("raised_by", user.id)
    .gte("created_at", new Date(Date.now() - SAME_REPORT_MINUTES * 60_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(REPORTS_AT_ONCE);
  if (recent.error) return formError(userMessage(recent.error, NOT_SENT), formData);

  // The same words about the same placement again: a second press of the button, or the
  // form sent twice. The first one arrived, so confirm that one and do not send another.
  const same = recent.data.find(
    (report) => report.placement_id === placementId && report.category === category && report.body === body,
  );
  if (same) redirect(reportConcernLink(placementId, same.id));

  if (recent.data.length >= REPORTS_AT_ONCE) {
    return formError(
      `You have sent a lot of reports in the last few minutes. Wait a few minutes, then send this one. ${CALL_999}`,
      formData,
    );
  }

  // The database does not hand the new row back to whoever inserts it, so the report is
  // found again afterwards: the newest of this person's reports with these words. The words
  // are compared here, not in the query, as a long report would not fit in its address.
  const sent = await supabase.from("reports").insert({ placement_id: placementId, category, body });
  if (sent.error) return formError(userMessage(sent.error, NOT_SENT), formData);

  const stored = await supabase
    .rpc("concerns")
    .select("id, body, created_at")
    .eq("raised_by", user.id)
    .eq("placement_id", placementId)
    .eq("category", category)
    .order("created_at", { ascending: false })
    .limit(REPORTS_AT_ONCE);
  const report = stored.data?.find((row) => row.body === body);
  // The report is in, so the person must not be told it was not sent. Sending it again finds
  // this one (the check above) and shows it.
  if (!report) return formError(NOT_SHOWN, formData);

  // The page this leads to reads the report back from the database before saying it was received.
  redirect(reportConcernLink(placementId, report.id));
}
