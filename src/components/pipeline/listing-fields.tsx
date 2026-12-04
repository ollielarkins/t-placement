import { useId, type ReactNode } from "react";
import { RadioField, SelectField, TextAreaField, TextField } from "@/components/ui/form";
import { REGIONS } from "@/lib/format";
import { choices, PLACEMENT_PATTERNS, REMOTE_MODES } from "@/lib/labels";

const regionOptions = Object.entries(REGIONS);
const remoteModeOptions = choices(REMOTE_MODES);
const patternOptions = choices(PLACEMENT_PATTERNS);

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-6 border-t border-line pt-6 first:border-t-0 first:pt-0">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

// The listing questions, used when creating a listing and when changing one.
export function ListingFields({ routes }: { routes: { id: number; name: string }[] }) {
  return (
    <>
      <FormSection title="About the placement">
        <TextField name="title" label="Title" hint="For example, Electrical engineering placement." />
        <TextAreaField
          name="description"
          label="Description"
          hint="Say what the student will do, what they will learn and who will look after them. It needs at least 50 characters before you can publish."
          rows={10}
        />
        <SelectField
          name="route_id"
          label="Route"
          hint="The area of work the placement is in."
          options={routes.map((route) => [String(route.id), route.name] as const)}
          placeholder="Choose a route"
          width="max-w-md"
        />
        <TextAreaField
          name="subjects"
          label="T Level subjects this placement suits"
          hint="One subject on each line."
          optional
          rows={3}
        />
      </FormSection>

      <FormSection title="Where it is">
        <RadioField name="remote_mode" label="Where the student will work" options={remoteModeOptions} />
        <TextField name="address_line1" label="Address line 1" autoComplete="address-line1" />
        <TextField name="town" label="Town or city" autoComplete="address-level2" width="max-w-sm" />
        <TextField name="postcode" label="Postcode" autoComplete="postal-code" width="max-w-40" />
        <SelectField name="region" label="Region" options={regionOptions} placeholder="Choose a region" width="max-w-sm" />
      </FormSection>

      <FormSection title="When it is">
        <TextField name="start_date" type="date" label="Start date" width="max-w-48" />
        <TextField name="end_date" type="date" label="End date" optional width="max-w-48" />
        <SelectField
          name="pattern"
          label="Pattern"
          options={patternOptions}
          placeholder="Choose a pattern"
          optional
          width="max-w-md"
        />
        <TextField
          name="hours_total"
          label="Total hours"
          hint="Across the whole placement."
          inputMode="numeric"
          width="max-w-28"
        />
        <TextField name="places" label="Number of places" hint="How many students you can take." inputMode="numeric" width="max-w-28" />
        <TextField
          name="closing_date"
          type="date"
          label="Closing date for applications"
          hint="Students can apply up to and including this day. Leave it empty to take applications until you pause or close the listing."
          optional
          width="max-w-48"
        />
      </FormSection>
    </>
  );
}
