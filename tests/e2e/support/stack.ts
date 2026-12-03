import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// The local Supabase stack's addresses and keys, read from the CLI when the tests start so
// that no key is ever written into a file.
type Stack = { apiUrl: string; publishableKey: string; secretKey: string; mailUrl: string };

let cached: Stack | undefined;

export function stack(): Stack {
  if (cached) return cached;
  const output = execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const env = Object.fromEntries(
    output
      .split("\n")
      .map((line) => /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim()))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => [match[1], match[2]]),
  );
  const need = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`supabase status did not print ${name}. Is the local stack running (npx supabase start)?`);
    return value;
  };
  cached = {
    apiUrl: need("API_URL"),
    publishableKey: need("PUBLISHABLE_KEY"),
    secretKey: need("SECRET_KEY"),
    mailUrl: need("MAILPIT_URL"),
  };
  return cached;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

// Full access, for setting tests up (never used by the app itself).
export function adminClient(): SupabaseClient {
  return createClient(stack().apiUrl, stack().secretKey, noSession);
}

// A client that acts as one signed-in person, like the app does.
export async function clientFor(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(stack().apiUrl, stack().publishableKey, noSession);
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Could not sign in ${email}: ${error.message}`);
  return client;
}
