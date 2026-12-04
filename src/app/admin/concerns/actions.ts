"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isReportStatus } from "@/lib/admin/concerns";
import { concernsHref } from "@/lib/admin/links";
import { pageNumber } from "@/lib/admin/paging";
import { requireAdmin } from "@/lib/auth/session";
import { isUuid } from "@/lib/documents/files";
import { userMessage } from "@/lib/errors";
import { formError, type FormState } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

const CONCERN_GONE = "That concern could not be found. Go back to the list of concerns and check.";

// Picks a concern up, closes it or opens it again. The database records which admin did it
// and when, and refuses anyone who is not a T-Placement admin. Asking for the status a
// concern already has changes nothing, so a form sent twice is harmless.
export async function setConcernStatus(_state: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const reportId = formData.get("report_id");
  const status = formData.get("status");
  if (!isUuid(reportId) || !isReportStatus(status)) return formError(CONCERN_GONE);

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_report_status", { p_report_id: reportId, p_status: status });
  if (error) return formError(userMessage(error));

  // Back to the same page of the list, at the same concern.
  const page = formData.get("page");
  revalidatePath("/", "layout");
  redirect(concernsHref(pageNumber(typeof page === "string" ? page : undefined), { notice: `concern-${status}`, concernId: reportId }));
}
