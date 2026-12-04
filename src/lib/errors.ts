// Turning database and sign-in errors into words for the person using the site.
//
// The workflow functions in the database raise two kinds of error on purpose:
//   P0001  a rule was broken; the message is written for the user ("Give a reason.")
//   42501  the caller is not allowed; our functions give a message, Postgres itself gives
//          "permission denied for ..." or "new row violates row-level security policy ..."
// Anything else is a fault on our side: log it and show a general message.

export type DbError = { code?: string; message?: string; details?: string | null; hint?: string | null };

export const GENERIC_ERROR = "Something went wrong on our side. Try again in a moment.";
const NOT_ALLOWED = "You do not have permission to do that.";

export function userMessage(error: DbError | null | undefined, fallback: string = GENERIC_ERROR): string {
  if (!error) return fallback;
  const message = error.message?.trim();
  if (error.code === "P0001" && message) return message;
  if (error.code === "42501") {
    const fromPostgres = !message || /^permission denied|row-level security/i.test(message);
    return fromPostgres ? NOT_ALLOWED : message;
  }
  console.error("Unexpected database error", { code: error.code, message: error.message, details: error.details });
  return fallback;
}

// Thrown by pages when a read fails. The message is logged; the person sees app/error.tsx.
export class DataError extends Error {
  constructor(what: string, cause: DbError) {
    super(`${what}: ${cause.code ?? "?"} ${cause.message ?? ""}`.trim());
    this.name = "DataError";
  }
}

// Reads return { data, error }. These unwrap one, throwing on a real error.
type ReadResult = { data: unknown; error: DbError | null };

// For a query that returns a list.
export function rowsOf<R extends ReadResult>(result: R, what: string): NonNullable<R["data"]> {
  if (result.error) throw new DataError(what, result.error);
  return (result.data ?? []) as NonNullable<R["data"]>;
}

// For a query that returns one row or nothing (.maybeSingle()).
export function rowOf<R extends ReadResult>(result: R, what: string): NonNullable<R["data"]> | null {
  if (result.error) throw new DataError(what, result.error);
  return (result.data ?? null) as NonNullable<R["data"]> | null;
}

type AuthError = { code?: string; status?: number; message?: string };

// Messages for errors from Supabase Auth, keyed by its error codes.
export function authMessage(error: AuthError, fallback: string = GENERIC_ERROR): string {
  switch (error.code) {
    case "invalid_credentials":
    case "email_not_confirmed":
      return "The email address or password is not right.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many tries. Wait a minute, then try again.";
    case "weak_password":
      return "Choose a longer password: at least 10 characters.";
    case "same_password":
      return "Choose a password you have not used here before.";
    case "current_password_required":
    case "current_password_invalid":
      return "Your current password is not right.";
    case "otp_expired":
      return "This link has expired or has already been used.";
    case "validation_failed":
      return "Check the details you entered and try again.";
    default:
      console.error("Unexpected sign-in error", { code: error.code, status: error.status, message: error.message });
      return fallback;
  }
}
