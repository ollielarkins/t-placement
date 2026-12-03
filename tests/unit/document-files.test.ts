import { describe, expect, it } from "vitest";
import {
  attachmentHeader,
  checkFile,
  cleanFileName,
  contentTypeOf,
  DOWNLOAD_CONTENT_SECURITY_POLICY,
  downloadHeaders,
  extensionOfPath,
  isUuid,
  MAX_DOCUMENT_BYTES,
  sniffDocumentType,
  storagePathFor,
} from "@/lib/documents/files";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);

const PDF = text("%PDF-1.7\n");
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00);

describe("working out what a file really is", () => {
  it("knows a PDF, a JPG and a PNG by their first bytes", () => {
    expect(sniffDocumentType(PDF)).toBe("pdf");
    expect(sniffDocumentType(JPG)).toBe("jpg");
    expect(sniffDocumentType(PNG)).toBe("png");
  });

  it.each([
    ["plain text", text("Certificate of insurance")],
    ["a web page", text("<!doctype html><script>alert(1)</script>")],
    ["a Word document (a zip file)", bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00)],
    ["a Windows program", bytes(0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00)],
    ["a GIF", text("GIF89a......")],
    ["a PDF header that does not start the file", text(" %PDF-1.7")],
    ["a file cut off before the end of its signature", bytes(0x89, 0x50, 0x4e)],
    ["nothing at all", bytes()],
  ])("refuses %s", (_name, content) => {
    expect(sniffDocumentType(content)).toBeNull();
  });

  it("names the type we send back for each kind of file", () => {
    expect(contentTypeOf("pdf")).toBe("application/pdf");
    expect(contentTypeOf("jpg")).toBe("image/jpeg");
    expect(contentTypeOf("png")).toBe("image/png");
  });
});

describe("checking a file before it is stored", () => {
  it("accepts a real file and says what it is, whatever it is called", async () => {
    expect(await checkFile(new File([PNG], "holiday.pdf", { type: "application/pdf" }))).toEqual({ extension: "png" });
  });

  it("refuses an empty file", async () => {
    expect(await checkFile(new File([], "empty.pdf"))).toEqual({ problem: "empty" });
  });

  it("refuses a text file renamed to .pdf, even when the browser says it is a PDF", async () => {
    const renamed = new File(["just some words"], "insurance.pdf", { type: "application/pdf" });
    expect(await checkFile(renamed)).toEqual({ problem: "wrong_type" });
  });

  it("accepts a file of exactly 10 MB and refuses one byte more", async () => {
    const filler = new Uint8Array(MAX_DOCUMENT_BYTES - PDF.length);
    expect(await checkFile(new File([PDF, filler], "big.pdf"))).toEqual({ extension: "pdf" });
    expect(await checkFile(new File([PDF, filler, bytes(0)], "bigger.pdf"))).toEqual({ problem: "too_large" });
  });

  it("does not read a file that is too big", async () => {
    let read = false;
    const huge = {
      size: MAX_DOCUMENT_BYTES + 1,
      slice() {
        read = true;
        return new Blob([PDF]);
      },
    };
    expect(await checkFile(huge)).toEqual({ problem: "too_large" });
    expect(read).toBe(false);
  });
});

describe("where a file is stored", () => {
  const organisation = "0b0e7a52-8f0e-4c55-9f43-1d2a3b4c5d6e";
  const file = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

  it("is the organisation's folder and a random name, nothing the person typed", () => {
    expect(storagePathFor(organisation, file, "pdf")).toBe(`${organisation}/${file}.pdf`);
  });

  it("reads the kind of file back from a path", () => {
    expect(extensionOfPath(`${organisation}/${file}.pdf`)).toBe("pdf");
    expect(extensionOfPath(`${organisation}/${file}.jpg`)).toBe("jpg");
    expect(extensionOfPath(`${organisation}/${file}.png`)).toBe("png");
  });

  it.each(["x/y.html", "x/y.jpeg", "x/y.PDF", "x/y", "x/y.", "x/toString", "x/y.constructor"])(
    "does not recognise %s",
    (path) => {
      expect(extensionOfPath(path)).toBeNull();
    },
  );
});

describe("checking an id", () => {
  it("accepts ids as the database writes them", () => {
    expect(isUuid("7c9e6679-7425-40de-944b-e07fc1f90ae7")).toBe(true);
    expect(isUuid("7C9E6679-7425-40DE-944B-E07FC1F90AE7")).toBe(true);
  });

  it.each([
    "",
    "anything",
    "7c9e6679-7425-40de-944b-e07fc1f90ae",
    "7c9e6679-7425-40de-944b-e07fc1f90ae7 ",
    "7c9e6679-7425-40de-944b-e07fc1f90ae7/../x",
    "7c9e6679742540de944be07fc1f90ae7",
    null,
    undefined,
    42,
    ["7c9e6679-7425-40de-944b-e07fc1f90ae7"],
  ])("refuses %j", (value) => {
    expect(isUuid(value)).toBe(false);
  });
});

describe("the name shown for a file", () => {
  it("keeps an ordinary name and gives it the extension of what the file really is", () => {
    expect(cleanFileName("Insurance certificate 2027.pdf", "pdf")).toBe("Insurance certificate 2027.pdf");
    expect(cleanFileName("scan.JPEG", "jpg")).toBe("scan.jpg");
    expect(cleanFileName("certificate.exe", "pdf")).toBe("certificate.pdf");
    expect(cleanFileName("no extension", "png")).toBe("no extension.png");
    expect(cleanFileName("risk.assessment.v2.docx", "pdf")).toBe("risk.assessment.v2.pdf");
  });

  it("drops any folders, from Windows or anywhere else", () => {
    expect(cleanFileName("C:\\Users\\sam\\Desktop\\insurance.pdf", "pdf")).toBe("insurance.pdf");
    expect(cleanFileName("../../etc/passwd", "pdf")).toBe("passwd.pdf");
    expect(cleanFileName("/var/tmp/scan.png", "png")).toBe("scan.png");
  });

  it("removes characters that are invisible or change the direction of text", () => {
    // "invoice" then a right-to-left override, which would show "exe.fdp" backwards.
    expect(cleanFileName("invoice\u202efdp.exe", "pdf")).toBe("invoicefdp.pdf");
    expect(cleanFileName("in\u200bsur\u0000ance\ufeff.pdf", "pdf")).toBe("insurance.pdf");
    expect(cleanFileName("line\nbreak\ttab.pdf", "pdf")).toBe("linebreaktab.pdf");
  });

  it("removes characters that cannot be in a file name on Windows", () => {
    expect(cleanFileName('a<b>c:d"e|f?g*h.pdf', "pdf")).toBe("a b c d e f g h.pdf");
  });

  it("keeps letters from other alphabets and accents", () => {
    expect(cleanFileName("Tystysgrif yswiriant ŵ.pdf", "pdf")).toBe("Tystysgrif yswiriant ŵ.pdf");
    expect(cleanFileName("保険証書.pdf", "pdf")).toBe("保険証書.pdf");
    // An accent written as a separate mark is joined to its letter.
    expect(cleanFileName("cafe\u0301.pdf", "pdf")).toBe("caf\u00e9.pdf");
  });

  it("falls back to a plain name when nothing usable is left", () => {
    expect(cleanFileName("", "pdf")).toBe("document.pdf");
    expect(cleanFileName(".pdf", "pdf")).toBe("document.pdf");
    expect(cleanFileName("...", "jpg")).toBe("document.jpg");
    expect(cleanFileName(" \u200b ", "png")).toBe("document.png");
    expect(cleanFileName("\ud800.pdf", "pdf")).toBe("document.pdf");
  });

  it("avoids names Windows keeps for itself", () => {
    expect(cleanFileName("CON.pdf", "pdf")).toBe("CON file.pdf");
    expect(cleanFileName("lpt1.png", "png")).toBe("lpt1 file.png");
    expect(cleanFileName("contract.pdf", "pdf")).toBe("contract.pdf");
  });

  it("shortens a very long name", () => {
    const name = cleanFileName(`${"a".repeat(300)}.pdf`, "pdf");
    expect(name).toBe(`${"a".repeat(100)}.pdf`);
    // Counted in whole characters, so an emoji is never cut in half.
    expect(cleanFileName(`${"😀".repeat(150)}.pdf`, "pdf")).toBe(`${"😀".repeat(100)}.pdf`);
  });

  it.each([
    "Insurance certificate 2027.pdf",
    "certificate.exe",
    "CON.pdf",
    `${"a".repeat(99)}. b.pdf`,
    "invoice\u202efdp.exe",
    "a.b.c.d",
    "  spaced   out  .pdf",
  ])("gives the same name when a cleaned name is cleaned again: %j", (original) => {
    const once = cleanFileName(original, "pdf");
    expect(cleanFileName(once, "pdf")).toBe(once);
  });
});

describe("the headers a download is sent with", () => {
  it("always says to save the file, with a plain name and the full name", () => {
    expect(attachmentHeader("insurance.pdf")).toBe("attachment; filename=\"insurance.pdf\"; filename*=UTF-8''insurance.pdf");
    expect(attachmentHeader("Employers’ liability – “2027”.pdf")).toBe(
      "attachment; filename=\"Employers_ liability _ _2027_.pdf\"; filename*=UTF-8''Employers%E2%80%99%20liability%20%E2%80%93%20%E2%80%9C2027%E2%80%9D.pdf",
    );
  });

  it("cannot be broken out of with quotes, percent signs or line breaks", () => {
    const header = attachmentHeader('a"; filename="evil.exe\r\nSet-Cookie: x=1 100%.pdf');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header.startsWith('attachment; filename="a_; filename=_evil.exe__Set-Cookie: x=1 100_.pdf";')).toBe(true);
    expect(header).toContain("filename*=UTF-8''a%22%3B%20filename%3D%22evil.exe%0D%0ASet-Cookie%3A%20x%3D1%20100%25.pdf");
  });

  it("escapes the characters that end the full name early in some software", () => {
    expect(attachmentHeader("it's (final)*.pdf")).toContain("filename*=UTF-8''it%27s%20%28final%29%2A.pdf");
  });

  it("copes with half a character", () => {
    expect(attachmentHeader("bad\ud800name.pdf")).toBe("attachment; filename=\"badname.pdf\"; filename*=UTF-8''badname.pdf");
  });

  it("sends the type from our own list and tells the browser to trust it", () => {
    const headers = downloadHeaders("png", "scan.png");
    expect(headers.get("Content-Type")).toBe("image/png");
    expect(headers.get("Content-Disposition")).toBe("attachment; filename=\"scan.png\"; filename*=UTF-8''scan.png");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Cache-Control")).toBe("private, no-store");
    expect(headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  });

  it("gives the file a policy of its own that allows nothing", () => {
    expect(downloadHeaders("pdf", "x.pdf").get("Content-Security-Policy")).toBe(DOWNLOAD_CONTENT_SECURITY_POLICY);
    expect(DOWNLOAD_CONTENT_SECURITY_POLICY).toContain("sandbox");
    expect(DOWNLOAD_CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(DOWNLOAD_CONTENT_SECURITY_POLICY).not.toContain("unsafe");
  });
});
