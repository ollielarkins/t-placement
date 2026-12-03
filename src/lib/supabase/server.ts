import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseKey, supabaseUrl } from "@/lib/env";
import { sessionCookieOptions } from "./cookies";
import type { Database } from "./database.types";

// A Supabase client for this request, acting as the signed-in person (or as nobody).
// Make a new one per request: never keep one in a module-level variable.
//
// Server Components cannot set cookies, so the write below is skipped there. That is safe
// because src/proxy.ts has already refreshed the session before the page renders.
// Server Actions and Route Handlers can set cookies, and do.
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(supabaseUrl(), supabaseKey(), {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      encode: "tokens-only",
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Rendering a Server Component: cookies are read-only here.
        }
      },
    },
  });
}

export type ServerClient = Awaited<ReturnType<typeof createClient>>;
