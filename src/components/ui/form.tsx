"use client";

import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/forms";
import { Button, type ButtonVariant } from "./button";

// Forms post to a Server Action and work with or without JavaScript. When the action sends
// the form back (a field is wrong, the database said no), the fields below show the message
// next to the field and keep what was typed.

export type FormAction = (state: FormState, formData: FormData) => Promise<FormState>;

const FormContext = createContext<FormState>({});

type ActionFormProps = {
  action: FormAction;
  children: ReactNode;
  // Values to start with, for forms that edit something that exists.
  values?: Record<string, string>;
  className?: string;
};

export function ActionForm({ action, children, values, className = "space-y-6" }: ActionFormProps) {
  const [state, formAction] = useActionState(action, { values });

  // Each time the action answers, the fields are built afresh so every kind of field
  // (including dropdowns and tick boxes) shows the values that came back.
  const [seen, setSeen] = useState(state);
  const [round, setRound] = useState(0);
  if (seen !== state) {
    setSeen(state);
    setRound(round + 1);
  }

  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (round > 0 && state.message) summary.current?.focus();
  }, [round, state.message]);

  return (
    <form action={formAction} className={className} noValidate>
      {state.message ? (
        <div
          ref={summary}
          role="alert"
          tabIndex={-1}
          className="rounded-md border-l-4 border-alert bg-alert-tint px-4 py-3 text-sm font-semibold text-alert"
        >
          {state.message}
        </div>
      ) : null}
      <FormContext value={state}>
        <div key={round} className="space-y-6">
          {children}
        </div>
      </FormContext>
    </form>
  );
}

function useField(name: string) {
  const state = useContext(FormContext);
  return { error: state.fieldErrors?.[name], value: state.values?.[name] };
}

const controlClass = (error: string | undefined, extra = "") =>
  [
    "mt-2 block w-full rounded-md border bg-white px-3 py-2 text-base text-charcoal",
    error ? "border-alert" : "border-line-strong",
    extra,
  ].join(" ");

type FieldShellProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: ReactNode;
};

function FieldShell({ id, label, hint, error, optional, children }: FieldShellProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-navy">
        {label}
        {optional ? <span className="font-normal text-muted"> (optional)</span> : null}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm font-semibold text-alert">
          {error}
        </p>
      ) : null}
      {children}
    </div>
  );
}

const describedBy = (id: string, hint?: string, error?: string) =>
  [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;

type CommonFieldProps = {
  name: string;
  label: string;
  hint?: string;
  optional?: boolean;
};

type TextFieldProps = CommonFieldProps & {
  type?: "text" | "email" | "password" | "url" | "tel" | "date" | "number";
  autoComplete?: string;
  inputMode?: "text" | "numeric" | "email" | "tel" | "url";
  maxLength?: number;
  // Tailwind width class for short answers, for example "max-w-40" for a postcode.
  width?: string;
};

export function TextField({ name, label, hint, optional, type = "text", width, ...input }: TextFieldProps) {
  const id = useId();
  const { error, value } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} optional={optional}>
      <input
        {...input}
        id={id}
        name={name}
        type={type}
        // What someone typed as a password is never sent back to the page.
        defaultValue={type === "password" ? undefined : (value ?? "")}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={controlClass(error, width)}
      />
    </FieldShell>
  );
}

type TextAreaFieldProps = CommonFieldProps & { rows?: number; maxLength?: number };

export function TextAreaField({ name, label, hint, optional, rows = 5, maxLength }: TextAreaFieldProps) {
  const id = useId();
  const { error, value } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} optional={optional}>
      <textarea
        id={id}
        name={name}
        rows={rows}
        maxLength={maxLength}
        defaultValue={value ?? ""}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={controlClass(error)}
      />
    </FieldShell>
  );
}

type SelectFieldProps = CommonFieldProps & {
  options: ReadonlyArray<readonly [value: string, label: string]>;
  // Text for the empty first choice, for example "Choose a region".
  placeholder?: string;
  width?: string;
};

export function SelectField({ name, label, hint, optional, options, placeholder, width }: SelectFieldProps) {
  const id = useId();
  const { error, value } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} optional={optional}>
      <select
        id={id}
        name={name}
        defaultValue={value ?? ""}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={controlClass(error, width)}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

type ChoiceGroupProps = CommonFieldProps & {
  options: ReadonlyArray<readonly [value: string, label: string, hint?: string]>;
};

// One answer from a short list, shown as radio buttons.
export function RadioField({ name, label, hint, optional, options }: ChoiceGroupProps) {
  const id = useId();
  const { error, value } = useField(name);
  return (
    <fieldset aria-describedby={describedBy(id, hint, error)}>
      <legend className="text-sm font-semibold text-navy">
        {label}
        {optional ? <span className="font-normal text-muted"> (optional)</span> : null}
      </legend>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm font-semibold text-alert">
          {error}
        </p>
      ) : null}
      <div className="mt-2 space-y-2">
        {options.map(([optionValue, optionLabel, optionHint]) => (
          <label key={optionValue} className="flex items-start gap-3 text-base text-charcoal">
            <input
              type="radio"
              name={name}
              value={optionValue}
              defaultChecked={value === optionValue}
              className="mt-1 size-4 accent-teal-dark"
            />
            <span>
              {optionLabel}
              {optionHint ? <span className="block text-sm text-muted">{optionHint}</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type CheckboxFieldProps = { name: string; label: string; hint?: string };

// A single tick box. Sends "on" when ticked and nothing when not.
export function CheckboxField({ name, label, hint }: CheckboxFieldProps) {
  const id = useId();
  const { error, value } = useField(name);
  return (
    <div>
      {error ? (
        <p id={`${id}-error`} className="mb-1 text-sm font-semibold text-alert">
          {error}
        </p>
      ) : null}
      <label htmlFor={id} className="flex items-start gap-3 text-base text-charcoal">
        <input
          id={id}
          type="checkbox"
          name={name}
          defaultChecked={value === "on"}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          className="mt-1 size-4 accent-teal-dark"
        />
        <span>
          {label}
          {hint ? (
            <span id={`${id}-hint`} className="block text-sm text-muted">
              {hint}
            </span>
          ) : null}
        </span>
      </label>
    </div>
  );
}

type FileFieldProps = CommonFieldProps & { accept: string };

export function FileField({ name, label, hint, optional, accept }: FileFieldProps) {
  const id = useId();
  const { error } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} optional={optional}>
      <input
        id={id}
        name={name}
        type="file"
        accept={accept}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className="mt-2 block w-full text-sm text-charcoal file:mr-4 file:rounded-md file:border file:border-navy file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold file:text-navy"
      />
    </FieldShell>
  );
}

type SubmitButtonProps = { children: ReactNode; variant?: ButtonVariant; pendingLabel?: string };

// The button that sends the form. It cannot be pressed twice while the form is on its way.
export function SubmitButton({ children, variant = "primary", pendingLabel }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending} aria-disabled={pending}>
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
