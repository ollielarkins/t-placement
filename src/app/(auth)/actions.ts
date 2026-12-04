"use server";

import type { Route } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { z } from "zod";
import { getMembership, getProfile, homeFor, requireUser } from "@/lib/auth/session";
import { authMessage, userMessage } from "@/lib/errors";
import { formError, parseForm, type FormState } from "@/lib/forms";
import { safeNextPath } from "@/lib/safe-next";
import { isSessionCookie, SIGNED_OUT_COOKIE, signedOutCookieOptions } from "@/lib/supabase/cookies";
import { createClient } from "@/lib/supabase/server";
import { emailField, fullNameField, newPasswordField } from "@/lib/validation";

// Signing up, signing in and the links we email. All of it runs on the server: the browser
// only ever talks to our own site.
//
// The order of sign-up matters. Nobody chooses a password until they have proved they own
// the email address (by using the link we send). If a password could be set first, someone
// could register another person's address with a password of their own and wait.

const RATE_LIMITED = new Set(["over_email_send_rate_limit", "over_request_rate_limit"]);

const signInSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password"),
});

export async function signIn(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(signInSchema, formData, { secret: ["password"] });
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return formError(authMessage(error), formData, ["password"]);

  redirect((safeNextPath(formData.get("next")) ?? "/") as Route);
}

const emailOnlySchema = z.object({ email: emailField });

// "Email me a sign-in link". The answer is the same whether or not the address has an
// account, so this cannot be used to find out who is registered.
export async function requestSignInLink(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(emailOnlySchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: false },
  });
  if (error?.code && RATE_LIMITED.has(error.code)) return formError(authMessage(error), formData);

  redirect("/check-email?kind=sign-in");
}

const signUpSchema = z.object({ email: emailField });

// Creates the account (no password yet) and emails a link to confirm the address.
// If the address already has an account, Supabase emails a sign-in link instead, and the
// screen says the same thing either way. No name is asked for here: anyone can type any
// address, so the database forgets whatever was given before the address was proved, and
// the person gives their name on the welcome page instead.
export async function signUp(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(signUpSchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: true },
  });
  if (error) return formError(authMessage(error), formData);

  redirect("/check-email?kind=sign-up");
}

export async function requestPasswordReset(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(emailOnlySchema, formData);
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email);
  if (error?.code && RATE_LIMITED.has(error.code)) return formError(authMessage(error), formData);

  redirect("/check-email?kind=reset");
}

const LINK_TYPES = ["signup", "invite", "magiclink", "recovery", "email_change", "email"] as const;

const confirmSchema = z.object({
  token_hash: z.string().min(20).max(200),
  type: z.enum(LINK_TYPES),
});

// The button on the page an emailed link opens. The link itself does nothing until the
// button is pressed, so email scanners that open links cannot use it up.
export async function confirmEmailLink(_state: FormState, formData: FormData): Promise<FormState> {
  const parsed = confirmSchema.safeParse({
    token_hash: formData.get("token_hash"),
    type: formData.get("type"),
  });
  const expired = "This link has expired or has already been used. Ask for a new one.";
  if (!parsed.success) return { message: expired };

  const type: EmailOtpType = parsed.data.type;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: parsed.data.token_hash, type });
  if (error) return { message: error.code === "otp_expired" ? expired : authMessage(error) };

  if (type === "signup" || type === "invite") redirect("/welcome");
  if (type === "recovery") redirect("/account/new-password");
  // Changing email needs the link in both emails. After the first, there is no session yet.
  if (type === "email_change" && !data.session) redirect("/check-email?kind=email-change");
  redirect("/");
}

const welcomeSchema = z.object({ full_name: fullNameField, password: newPasswordField });

// Straight after confirming a new account: say who you are and choose a password.
export async function finishAccount(_state: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(welcomeSchema, formData, { secret: ["password"] });
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return formError(authMessage(error), formData, ["password"]);

  const saved = await supabase.from("profiles").update({ full_name: parsed.data.full_name }).eq("id", user.id);
  if (saved.error) return formError(userMessage(saved.error), formData, ["password"]);

  // Any other session for this account ends now. There should not be one, but if someone
  // else got in before the password was chosen, this puts them out.
  await supabase.auth.signOut({ scope: "others" });

  const [profile, membership] = await Promise.all([getProfile(), getMembership()]);
  redirect(`${homeFor(profile?.role ?? null, Boolean(membership))}?notice=account-ready`);
}

const newPasswordSchema = z.object({ password: newPasswordField });

// After a "reset your password" link: choose the new password.
export async function saveNewPassword(_state: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = parseForm(newPasswordSchema, formData, { secret: ["password"] });
  if (parsed.state) return parsed.state;

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return formError(authMessage(error), formData, ["password"]);

  // Sign out everywhere else: a reset usually means the old password was lost or exposed.
  await supabase.auth.signOut({ scope: "others" });

  const [profile, membership] = await Promise.all([getProfile(), getMembership()]);
  redirect(`${homeFor(profile?.role ?? null, Boolean(membership))}?notice=password-saved`);
}

// Signs out this browser only (other devices stay signed in).
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sessionId = typeof data?.claims?.session_id === "string" ? data.claims.session_id : null;

  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) console.error("Sign-out could not reach the sign-in service", { code: error.code, message: error.message });

  // Whatever the sign-in service said, this browser is signed out: the cookie goes, and the
  // session is noted as ended so that it is refused if its cookie ever comes back
  // (see src/lib/supabase/cookies.ts).
  const cookieStore = await cookies();
  for (const { name } of cookieStore.getAll().filter((cookie) => isSessionCookie(cookie.name))) {
    cookieStore.delete(name);
  }
  if (sessionId) cookieStore.set(SIGNED_OUT_COOKIE, sessionId, signedOutCookieOptions());

  redirect("/sign-in?notice=signed-out");
}
