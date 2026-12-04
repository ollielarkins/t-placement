import { stack } from "./stack";

// Reads the emails the local Supabase stack "sends" (they are caught by Mailpit).

type MailSummary = { ID: string; Subject: string; Created: string };

async function search(to: string): Promise<MailSummary[]> {
  const response = await fetch(`${stack().mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
  if (!response.ok) throw new Error(`Mailpit search failed: ${response.status}`);
  const body = (await response.json()) as { messages: MailSummary[] };
  return body.messages;
}

// Waits for an email to `to` whose subject contains `subject`, and returns the first link in it.
export async function emailLink(to: string, subject: string, timeoutMs = 15_000): Promise<URL> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const message = (await search(to)).find((mail) => mail.Subject.includes(subject));
    if (message) {
      const response = await fetch(`${stack().mailUrl}/api/v1/message/${message.ID}`);
      const body = (await response.json()) as { HTML: string };
      const href = /href="([^"]+)"/.exec(body.HTML)?.[1];
      if (!href) throw new Error(`The "${message.Subject}" email to ${to} has no link`);
      return new URL(href.replaceAll("&amp;", "&"));
    }
    if (Date.now() > deadline) throw new Error(`No "${subject}" email arrived for ${to}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

export async function emailSubjects(to: string): Promise<string[]> {
  return (await search(to)).map((mail) => mail.Subject);
}
