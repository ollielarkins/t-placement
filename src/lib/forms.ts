import type { z } from "zod";

// What a form's Server Action sends back when the form needs showing again.
// `values` lets the form keep what was typed (never passwords or files).
export type FormState = {
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
};

export const EMPTY_FORM: FormState = {};

export const CHECK_FIELDS = "There is a problem. Check the answers below.";

// Text fields from a submitted form, trimmed. Files are left out; repeated names (a group
// of tick boxes) are joined with commas.
export function formValues(formData: FormData, omit: string[] = []): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value !== "string" || name.startsWith("$ACTION") || omit.includes(name)) continue;
    const text = value.trim();
    values[name] = name in values ? `${values[name]},${text}` : text;
  }
  return values;
}

type Parsed<T> = { data: T; state?: undefined } | { data?: undefined; state: FormState };

// Checks a submitted form against a schema. On failure, returns the state to send back:
// one message per field (the first problem found) and the values to keep.
export function parseForm<S extends z.ZodType>(
  schema: S,
  formData: FormData,
  options: { secret?: string[] } = {},
): Parsed<z.infer<S>> {
  const secret = options.secret ?? [];
  const all = formValues(formData);
  const result = schema.safeParse(all);
  if (result.success) return { data: result.data };

  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? "form");
    if (!(field in fieldErrors)) fieldErrors[field] = issue.message;
  }
  const values = Object.fromEntries(Object.entries(all).filter(([name]) => !secret.includes(name)));
  return { state: { message: CHECK_FIELDS, fieldErrors, values } };
}

// A failed action that is not about one field (the database refused, the email was wrong).
export function formError(message: string, formData?: FormData, secret: string[] = []): FormState {
  return { message, values: formData ? formValues(formData, secret) : undefined };
}
