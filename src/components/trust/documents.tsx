import type { ReactNode } from "react";
import { Badge, Table, Td } from "@/components/ui/display";
import { documentState, documentStatusText, londonDate, type DocumentSummary } from "@/lib/documents/checklist";
import { formatDate } from "@/lib/format";
import { DOCUMENT_KINDS, DOCUMENT_STATUS } from "@/lib/labels";

// Showing uploaded documents: on the employer's checks pages and on T-Placement's own.

const linkClass = "font-semibold text-teal-dark underline underline-offset-4 hover:text-navy";

// A link that downloads a document. It is a plain link, not a Next.js one: the address
// answers with a file to save, so it must not be fetched ahead of time or opened as a page.
export function DownloadLink({ document }: { document: Pick<DocumentSummary, "id" | "file_name"> }) {
  return (
    <a href={`/files/${document.id}`} className={linkClass}>
      Download<span className="sr-only"> {document.file_name}</span>
    </a>
  );
}

// Where a document stands, in words with the date: "Checked on 3 December 2026".
export function DocumentStatus({ document, today }: { document: DocumentSummary; today: string }) {
  return <Badge tone={DOCUMENT_STATUS[documentState(document, today)].tone}>{documentStatusText(document, today)}</Badge>;
}

type DocumentTableProps = {
  caption: string;
  documents: DocumentSummary[];
  // Today's date in the UK, as the database writes dates.
  today: string;
  // Says what kind of document each one is, for a list with more than one kind in it.
  showKind?: boolean;
  // Insurance runs out; a risk assessment does not.
  showExpiry?: boolean;
  // Something to do with each document, for example a link to delete it or to check it.
  action?: (document: DocumentSummary) => ReactNode;
};

export function DocumentTable({ caption, documents, today, showKind = false, showExpiry = false, action }: DocumentTableProps) {
  const head = [
    ...(showKind ? ["Document"] : []),
    "File",
    "Uploaded",
    ...(showExpiry ? ["Runs out"] : []),
    "Status",
    ...(action ? ["Action"] : []),
  ];
  return (
    <Table caption={caption} head={head}>
      {documents.map((document) => (
        <tr key={document.id}>
          {showKind ? <Td>{DOCUMENT_KINDS[document.kind]}</Td> : null}
          {/* Wide enough for most names on one line. A long one breaks at a hyphen or a
              space where it can, and anywhere at all only when it has to. */}
          <Td className="min-w-52">
            <span className="block wrap-anywhere">{document.file_name}</span>
            <DownloadLink document={document} />
          </Td>
          <Td>{formatDate(londonDate(document.created_at))}</Td>
          {showExpiry ? (
            <Td>{document.expires_on ? formatDate(document.expires_on) : document.kind === "insurance" ? "Not given" : null}</Td>
          ) : null}
          <Td className="whitespace-nowrap">
            <DocumentStatus document={document} today={today} />
          </Td>
          {action ? <Td>{action(document)}</Td> : null}
        </tr>
      ))}
    </Table>
  );
}
