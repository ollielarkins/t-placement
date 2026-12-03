import type { Metadata } from "next";
import { SimplePage } from "@/components/simple-page";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { requireUser } from "@/lib/auth/session";
import { saveNewPassword } from "../../actions";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function NewPasswordPage() {
  await requireUser();
  return (
    <SimplePage title="Choose a new password">
      <ActionForm action={saveNewPassword}>
        <TextField
          name="password"
          type="password"
          label="New password"
          hint="At least 10 characters. Three random words is a good way to make one."
          autoComplete="new-password"
        />
        <SubmitButton>Save password</SubmitButton>
      </ActionForm>
    </SimplePage>
  );
}
