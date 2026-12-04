import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { documentResponse } from "@/lib/documents/storage";
import { createClient } from "@/lib/supabase/server";

// Downloads one uploaded document: /files/<document id>.
//
// The file is looked up and read as the signed-in person, so the database decides who may
// have it: members of the organisation it belongs to, and T-Placement's admins. Everyone
// else, and any id that does not exist, gets the same 404.
//
// Files come back through our own address rather than straight from Storage because
// college and office web filters block Storage's address, and because a Storage link keeps
// working for anyone who has it until it runs out. They are always sent as downloads,
// never shown in the page (see downloadHeaders in src/lib/documents/files.ts).
export async function GET(_request: NextRequest, context: RouteContext<"/files/[id]">) {
  await requireUser();
  const { id } = await context.params;
  return documentResponse(await createClient(), id);
}
