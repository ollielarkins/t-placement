// "next" tells sign-in where to send someone afterwards. Only paths on our own site are
// accepted, so a crafted link cannot bounce people to another website.
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  if (/[\u0000-\u001f]/.test(value)) return null;
  return value;
}
