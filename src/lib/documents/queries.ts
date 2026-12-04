import "server-only";
import { getClient } from "@/lib/auth/session";
import { rowOf, rowsOf } from "@/lib/errors";
import type { DocumentSummary } from "./checklist";
import { cleanFileName, extensionOfPath } from "./files";
import { statusNoteOf } from "@/lib/organisations/notes";

// Reading an organisation's checks and documents. Row-level security returns them to the
// organisation's own members and to T-Placement's admins, and to nobody else.

const DOCUMENT_COLUMNS = "id, organisation_id, kind, file_name, storage_path, expires_on, checked_at, created_at";

type DocumentRow = DocumentSummary & { organisation_id: string; storage_path: string };

export type OrganisationDocument = DocumentSummary & { organisation_id: string };

// The name in the row was cleaned when the file was uploaded through the site, but a
// member can also write a row straight to the database. So the name is cleaned again
// every time it is read, and the page and the download always show the same safe name.
function tidy({ storage_path, ...document }: DocumentRow): OrganisationDocument {
  const extension = extensionOfPath(storage_path);
  return { ...document, file_name: extension ? cleanFileName(document.file_name, extension) : "document" };
}

// Every document an organisation has uploaded, newest first. An organisation's folder
// holds 200 files at most, so this list cannot grow without limit.
export async function listDocuments(organisationId: string): Promise<OrganisationDocument[]> {
  const supabase = await getClient();
  const rows = rowsOf(
    await supabase
      .from("documents")
      .select(DOCUMENT_COLUMNS)
      .eq("organisation_id", organisationId)
      .order("created_at", { ascending: false })
      .limit(250),
    "Reading the organisation's documents",
  );
  return rows.map(tidy);
}

// One document, or null when it does not exist or the person may not see it.
export async function getDocument(documentId: string): Promise<OrganisationDocument | null> {
  const supabase = await getClient();
  const row = rowOf(
    await supabase.from("documents").select(DOCUMENT_COLUMNS).eq("id", documentId).maybeSingle(),
    "Reading a document",
  );
  return row ? tidy(row) : null;
}

// What the checks page shows about the organisation itself.
export async function getVerification(organisationId: string) {
  const supabase = await getClient();
  const row = rowOf(
    await supabase
      .from("organisations")
      .select(
        "id, name, status, verified_at, status_notes:organisation_status_notes(note), employer:employers(companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email, safeguarding_lead_phone)",
      )
      .eq("id", organisationId)
      .eq("type", "employer")
      .maybeSingle(),
    "Reading your organisation's checks",
  );
  if (!row) return null;
  const { status_notes, ...organisation } = row;
  return { ...organisation, status_note: statusNoteOf({ status_notes }) };
}
