// Settings the server needs. They are read when first used, not when the file loads, so a
// missing value fails the request that needs it with a clear message.

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
  }
  return value;
}

export function supabaseUrl(): string {
  return required("SUPABASE_URL");
}

// The publishable key only identifies the project. What a signed-in person may do is
// decided by row-level security in the database, not by this key.
export function supabaseKey(): string {
  return required("SUPABASE_PUBLISHABLE_KEY");
}

// Where the app itself is served, for example https://tplacement.co.uk.
export function siteOrigin(): string {
  return new URL(required("SITE_URL")).origin;
}

// Optional. When set (https://api.postcodes.io), postcodes are looked up to get map
// coordinates. Left unset in development and tests so nothing calls out.
export function postcodeLookupUrl(): string | null {
  return process.env.POSTCODE_LOOKUP_URL || null;
}
