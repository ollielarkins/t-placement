import "server-only";
import type { ServerClient } from "@/lib/supabase/server";
import type { DocumentKind } from "./checklist";
import {
  checkFile,
  cleanFileName,
  contentTypeOf,
  DOCUMENTS_BUCKET,
  downloadHeaders,
  extensionOfPath,
  isUuid,
  storagePathFor,
} from "./files";

// Uploading, deleting and sending back an organisation's documents.
//
// Every function takes a Supabase client that is already acting as the signed-in person,
// so row-level security in the database and the policies on the Storage bucket decide what
// is allowed. Nothing here uses a secret key. Only web-standard pieces are used (File,
// ArrayBuffer, crypto.randomUUID, Response), so it runs the same on Node.js and on
// Cloudflare Workers.

// An organisation's folder holds this many files (private.document_folder_has_room).
export const FOLDER_LIMIT = 200;

export type UploadFailure = "empty" | "too_large" | "wrong_type" | "folder_full" | "not_allowed" | "failed";

// What to tell the person for each way an upload can fail.
export const UPLOAD_MESSAGES: Record<UploadFailure, string> = {
  empty: "Choose a file to upload.",
  too_large: "That file is too big. The limit is 10 MB.",
  wrong_type: "Upload a PDF, JPG or PNG. If your document is in Word, save it as a PDF first.",
  folder_full: `Your organisation has reached the limit of ${FOLDER_LIMIT} files. Delete documents you no longer need, then try again.`,
  not_allowed: "You cannot add documents for this organisation.",
  failed: "We could not save that file. Try again.",
};

export type UploadResult = { ok: true; documentId: string } | { ok: false; reason: UploadFailure };

export type UploadInput = {
  organisationId: string;
  kind: DocumentKind;
  // Straight from formData.get("file").
  file: File;
  // As the database writes dates (2027-12-31), or null.
  expiresOn: string | null;
};

// Checks the file, stores it, then records it in the documents table.
//
// The order matters: the file first, the row second (the database refuses a row whose file
// is not there). If the row cannot be saved the file is taken out again, so nothing is
// left in Storage that no document points to.
export async function uploadDocument(supabase: ServerClient, input: UploadInput): Promise<UploadResult> {
  const { organisationId, kind, file, expiresOn } = input;
  if (!isUuid(organisationId)) return { ok: false, reason: "not_allowed" };

  const checked = await checkFile(file);
  if (checked.problem) return { ok: false, reason: checked.problem };
  const { extension } = checked;

  // The path is ours from start to finish: nothing the person typed goes into it.
  const storagePath = storagePathFor(organisationId, crypto.randomUUID(), extension);
  const bucket = supabase.storage.from(DOCUMENTS_BUCKET);

  // Sent as bytes, not as the File: given a File, the Storage client sends the type the
  // browser claimed and ignores contentType. Given bytes, it sends the type named here,
  // which is the one worked out from the file itself.
  const uploaded = await bucket.upload(storagePath, await file.arrayBuffer(), {
    contentType: contentTypeOf(extension),
    upsert: false,
  });
  if (uploaded.error) {
    // Storage answers every refusal with HTTP 400; the real status is in statusCode.
    const status = uploaded.error.statusCode;
    if (status === "413") return { ok: false, reason: "too_large" };
    if (status === "415") return { ok: false, reason: "wrong_type" };
    if (status === "403") {
      // A full folder and "not a member" are refused with the same words. The person has
      // already been checked as a member, so look at the folder to tell which it is.
      return { ok: false, reason: (await folderIsFull(supabase, organisationId)) ? "folder_full" : "not_allowed" };
    }
    console.error("Document upload failed", { storagePath, status, message: uploaded.error.message });
    return { ok: false, reason: "failed" };
  }

  const saved = await supabase
    .from("documents")
    .insert({
      organisation_id: organisationId,
      kind,
      storage_path: storagePath,
      file_name: cleanFileName(file.name, extension),
      expires_on: expiresOn,
    })
    .select("id")
    .single();
  if (saved.error || !saved.data) {
    console.error("Document row could not be saved", { code: saved.error?.code, message: saved.error?.message });
    await removeFile(supabase, storagePath);
    return { ok: false, reason: saved.error?.code === "42501" ? "not_allowed" : "failed" };
  }
  return { ok: true, documentId: saved.data.id };
}

async function folderIsFull(supabase: ServerClient, organisationId: string): Promise<boolean> {
  const listed = await supabase.storage.from(DOCUMENTS_BUCKET).list(organisationId, { limit: FOLDER_LIMIT });
  if (listed.error) {
    console.error("Could not count an organisation's files", { organisationId, message: listed.error.message });
    return false;
  }
  return listed.data.length >= FOLDER_LIMIT;
}

// Takes a file out of Storage. The database only allows it once no document points to the
// file. A refusal comes back as an empty list rather than an error, so both are checked.
// A file that cannot be removed is left behind with no row: harmless, and logged so that
// a clean-up can find it.
async function removeFile(supabase: ServerClient, storagePath: string): Promise<void> {
  const removed = await supabase.storage.from(DOCUMENTS_BUCKET).remove([storagePath]);
  if (removed.error || removed.data.length === 0) {
    console.error("Document file left without a row", { storagePath, message: removed.error?.message });
  }
}

export type DeleteFailure = "not_found" | "checked" | "failed";

export const DELETE_MESSAGES: Record<DeleteFailure, string> = {
  not_found: "That document no longer exists.",
  checked: "This document has been checked by T-Placement and can no longer be deleted.",
  failed: "We could not delete that document. Try again.",
};

export type DeleteResult = { ok: true } | { ok: false; reason: DeleteFailure };

// Deletes one of this organisation's documents: the row, then the file. The row goes first
// because the database refuses to delete a file while a row points to it, and refuses to
// delete a row once T-Placement has checked it.
export async function deleteDocument(
  supabase: ServerClient,
  organisationId: string,
  documentId: string,
): Promise<DeleteResult> {
  if (!isUuid(organisationId) || !isUuid(documentId)) return { ok: false, reason: "not_found" };

  const deleted = await supabase
    .from("documents")
    .delete()
    .eq("id", documentId)
    .eq("organisation_id", organisationId)
    .select("storage_path");
  if (deleted.error) {
    console.error("Document delete failed", { documentId, code: deleted.error.code, message: deleted.error.message });
    return { ok: false, reason: "failed" };
  }

  const row = deleted.data[0];
  if (!row) {
    // Nothing was deleted and the database gave no error: either the document is not this
    // organisation's (or is gone), or it has been checked since the page was opened.
    const still = await supabase
      .from("documents")
      .select("checked_at")
      .eq("id", documentId)
      .eq("organisation_id", organisationId)
      .maybeSingle();
    return { ok: false, reason: still.data?.checked_at ? "checked" : "not_found" };
  }

  await removeFile(supabase, row.storage_path);
  return { ok: true };
}

const plain = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });

// The same answer for "no such file" and "not yours to see", so nothing is given away.
const notFound = () => plain(404, "File not found. It may have been deleted, or you may not have access to it.");

// The whole response for a download. Row-level security on the documents table decides
// whether the person may know the document exists, and the bucket's own policy decides
// again when the file is read. The file is passed through as it arrives rather than held
// in memory, and always as a download (see downloadHeaders).
export async function documentResponse(supabase: ServerClient, documentId: string): Promise<Response> {
  if (!isUuid(documentId)) return notFound();

  const found = await supabase.from("documents").select("storage_path, file_name").eq("id", documentId).maybeSingle();
  if (found.error) {
    console.error("Document lookup failed", { documentId, code: found.error.code, message: found.error.message });
    return plain(500, "Something went wrong on our side. Try again in a moment.");
  }
  if (!found.data) return notFound();

  // The database only accepts paths ending .pdf, .jpg or .png. Anything else is not a file
  // we stored, so it is not sent.
  const extension = extensionOfPath(found.data.storage_path);
  if (!extension) {
    console.error("Document has a path we would not have made", { documentId });
    return notFound();
  }

  const file = await supabase.storage.from(DOCUMENTS_BUCKET).download(found.data.storage_path).asStream();
  if (file.error || !file.data) {
    console.error("Document file missing or unreadable", { documentId, message: file.error?.message });
    return notFound();
  }

  // The name is cleaned again on the way out, so the download always carries the
  // extension of what the file really is, whatever name is in the row.
  return new Response(file.data, { headers: downloadHeaders(extension, cleanFileName(found.data.file_name, extension)) });
}
