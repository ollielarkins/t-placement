// What an uploaded document may be, how to tell what it really is, what to call it, and how
// to send it back. Small pure functions with no database and no network in them, so the
// upload action, the download route, the proxy and the unit tests can all use the same ones.
//
// Uploaded files are untrusted. Three rules follow from that, and the functions here are
// where each one is kept:
//   1. The type is worked out from the file's first bytes, never from its name or from
//      what the browser says it is.
//   2. The name a person gave a file is only ever shown or offered back as a download name.
//      It is never part of where the file is stored.
//   3. A file is only ever sent back as a download, with headers that stop a browser from
//      running or displaying it as part of our site.

export const DOCUMENTS_BUCKET = "organisation-documents";

// The same number as the Storage bucket's own limit: 10 MB.
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

// The most a form post may weigh before Next.js refuses to read it: the same number as
// serverActions.bodySizeLimit in next.config.ts ("11mb"), a little above the file limit to
// leave room for the rest of the form. src/proxy.ts answers anything bigger itself.
export const MAX_FORM_POST_BYTES = 11 * 1024 * 1024;

// For <input type="file" accept>. A hint to the browser's file picker, not a check.
export const DOCUMENT_ACCEPT = "application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png";

// The only kinds of file we take, with the bytes each one always starts with.
const FILE_TYPES = {
  pdf: { contentType: "application/pdf", signature: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  jpg: { contentType: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
  png: { contentType: "image/png", signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
} as const;

export type DocumentExtension = keyof typeof FILE_TYPES;

// How many bytes sniffDocumentType needs to see.
export const SIGNATURE_BYTES = 8;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ids come from addresses and forms, so they are checked before they go anywhere near a
// query. Anything that is not shaped like an id is treated as "no such thing".
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function contentTypeOf(extension: DocumentExtension): string {
  return FILE_TYPES[extension].contentType;
}

// Works out what a file is from its first bytes. Storage only checks the type the uploader
// claims, and the browser's claim comes from the file name, so neither is proof.
export function sniffDocumentType(firstBytes: Uint8Array): DocumentExtension | null {
  for (const extension of Object.keys(FILE_TYPES) as DocumentExtension[]) {
    const { signature } = FILE_TYPES[extension];
    if (firstBytes.length >= signature.length && signature.every((byte, index) => firstBytes[index] === byte)) {
      return extension;
    }
  }
  return null;
}

export type FileProblem = "empty" | "too_large" | "wrong_type";

// The checks made on a file before any of it is sent to Storage. The size is looked at
// first, so a file that is too big is refused without being read.
export async function checkFile(
  file: Pick<File, "size" | "slice">,
): Promise<{ extension: DocumentExtension; problem?: undefined } | { extension?: undefined; problem: FileProblem }> {
  if (file.size === 0) return { problem: "empty" };
  if (file.size > MAX_DOCUMENT_BYTES) return { problem: "too_large" };
  const extension = sniffDocumentType(new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer()));
  return extension ? { extension } : { problem: "wrong_type" };
}

// Where a file is stored: <organisation id>/<random id>.<pdf|jpg|png>. Nothing the person
// typed goes into it. The database refuses any other shape.
export function storagePathFor(organisationId: string, fileId: string, extension: DocumentExtension): string {
  return `${organisationId}/${fileId}.${extension}`;
}

// The kind of file a stored path says it is, or null for a path we would never have made.
export function extensionOfPath(storagePath: string): DocumentExtension | null {
  const extension = storagePath.slice(storagePath.lastIndexOf(".") + 1);
  return Object.hasOwn(FILE_TYPES, extension) ? (extension as DocumentExtension) : null;
}

// Names Windows keeps for itself: a file called "con.pdf" cannot be saved there.
const RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

const trimDotsAndSpaces = (value: string) => value.replace(/^[ .]+|[ .]+$/g, "");

// The name we show for a file and offer when it is downloaded. Drops any folder part,
// invisible and text-direction characters and the extension the person gave, then adds the
// extension that matches what the file really is, so "certificate.exe" can never come back
// as anything but "certificate.pdf". Cleaning a name twice gives the same name.
export function cleanFileName(original: string, extension: DocumentExtension): string {
  const withoutFolders = original.split(/[\\/]/).pop() ?? "";
  const stem = trimDotsAndSpaces(
    withoutFolders
      .normalize("NFC")
      // control characters, zero-width characters, text-direction marks, byte-order mark
      .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, "")
      // half of a surrogate pair on its own (it would make encodeURIComponent throw later)
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
      .replace(/\.[^.]*$/, "")
      .replace(/[<>:"|?*]/g, " ")
      .replace(/\s+/g, " "),
  );
  const short = trimDotsAndSpaces(Array.from(stem).slice(0, 100).join(""));
  const safe = RESERVED_NAME.test(short) ? `${short} file` : short;
  return `${safe || "document"}.${extension}`;
}

// Content-Disposition for a download: a plain-ASCII name for old software and the full
// name for everything else (RFC 6266).
export function attachmentHeader(fileName: string): string {
  const wellFormed = fileName.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
  const ascii = wellFormed.replace(/[^\x20-\x7e]/g, "_").replace(/["\\%]/g, "_");
  const utf8 = encodeURIComponent(wellFormed).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

// The Content-Security-Policy for a file being downloaded. If a browser ever shows the file
// instead of saving it, the file gets no scripts, no styles, no forms, no plugins and no
// access to our site. src/proxy.ts sends the same policy for everything under /files.
export const DOWNLOAD_CONTENT_SECURITY_POLICY = "default-src 'none'; sandbox; frame-ancestors 'none'";

// The headers for sending a stored file back through our own address.
export function downloadHeaders(extension: DocumentExtension, fileName: string): Headers {
  return new Headers({
    // From our own list, never from what was stored or what the uploader said.
    "Content-Type": contentTypeOf(extension),
    "Content-Disposition": attachmentHeader(fileName),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": DOWNLOAD_CONTENT_SECURITY_POLICY,
    "Cross-Origin-Resource-Policy": "same-origin",
  });
}
