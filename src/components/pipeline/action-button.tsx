import type { ReactNode } from "react";
import type { ButtonVariant } from "@/components/ui/button";
import { ActionForm, SubmitButton, type FormAction } from "@/components/ui/form";

type ActionButtonProps = {
  action: FormAction;
  // Hidden fields sent with the button: the id of the thing it acts on. The action checks
  // them like anything else from a browser.
  fields: Record<string, string>;
  variant?: ButtonVariant;
  children: ReactNode;
};

// A form that is one button, such as "Pause listing". If the action refuses, its message
// appears above the button.
export function ActionButton({ action, fields, variant, children }: ActionButtonProps) {
  return (
    <ActionForm action={action} className="space-y-3">
      <HiddenFields fields={fields} />
      <SubmitButton variant={variant}>{children}</SubmitButton>
    </ActionForm>
  );
}

export function HiddenFields({ fields }: { fields: Record<string, string> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}
