// T-Placement's note to an organisation about its status: the reason it gave when it
// rejected or suspended it. The note has a table of its own (organisation_status_notes)
// that only the organisation's own members and T-Placement's admins can read, so nobody
// else on the platform learns why an employer was turned down.
//
// A query embeds it one-to-one with
//   status_notes:organisation_status_notes(note)
// and statusNoteOf gives the note itself, or null when there is none.
export function statusNoteOf(row: { status_notes: { note: string } | null }): string | null {
  return row.status_notes?.note ?? null;
}
