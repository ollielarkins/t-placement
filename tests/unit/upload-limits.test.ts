import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { MAX_DOCUMENT_BYTES, MAX_FORM_POST_BYTES } from "@/lib/documents/files";

// Three numbers have to agree for a file that is too big to be refused politely:
// the file limit, the biggest form post Next.js will read for a Server Action, and the
// biggest post the proxy lets through. They are written in different files, so this test
// fails if one is changed without the others.

const megabytes = (size: unknown): number => {
  const match = /^(\d+)mb$/.exec(String(size));
  if (!match) throw new Error(`Expected a size like "11mb", got ${String(size)}`);
  return Number(match[1]) * 1024 * 1024;
};

describe("the limits on an upload", () => {
  it("lets the proxy answer exactly the posts that Next.js would refuse to read", () => {
    expect(megabytes(nextConfig.experimental?.serverActions?.bodySizeLimit)).toBe(MAX_FORM_POST_BYTES);
  });

  it("leaves room for the rest of the form around a file of the largest size", () => {
    expect(MAX_FORM_POST_BYTES).toBeGreaterThan(MAX_DOCUMENT_BYTES);
    // The proxy has to be able to pass on the biggest post a Server Action will read.
    expect(megabytes(nextConfig.experimental?.proxyClientMaxBodySize)).toBeGreaterThanOrEqual(MAX_FORM_POST_BYTES);
  });

  it("matches the limit on the Storage bucket", () => {
    expect(MAX_DOCUMENT_BYTES).toBe(10_485_760);
  });
});
