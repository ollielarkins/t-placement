import { SelectField, TextField } from "@/components/ui/form";
import { REGIONS, SIZE_BAND_LABELS } from "@/lib/format";

const regionOptions = Object.entries(REGIONS);
const sizeOptions = Object.entries(SIZE_BAND_LABELS);

// The organisation questions, used when setting one up and when editing it.
// `lockIdentity` hides the name and registration numbers once T-Placement has verified
// them: changing those needs us to check again.
export function OrganisationFields({ lockIdentity = false }: { lockIdentity?: boolean }) {
  return (
    <>
      {lockIdentity ? null : <TextField name="name" label="Organisation name" autoComplete="organization" />}
      <TextField name="address_line1" label="Address line 1" autoComplete="address-line1" />
      <TextField name="town" label="Town or city" autoComplete="address-level2" width="max-w-sm" />
      <TextField name="postcode" label="Postcode" autoComplete="postal-code" width="max-w-40" />
      <SelectField name="region" label="Region" options={regionOptions} placeholder="Choose a region" width="max-w-sm" />
      <TextField name="website" label="Website" optional inputMode="url" autoComplete="url" />
      <TextField
        name="sector"
        label="What your organisation does"
        hint="For example construction, software or adult social care."
        optional
      />
      <SelectField
        name="size_band"
        label="How many people work there"
        options={sizeOptions}
        placeholder="Choose a size"
        optional
        width="max-w-sm"
      />
      {lockIdentity ? null : (
        <>
          <TextField
            name="companies_house_number"
            label="Companies House number"
            hint="We use this to check your organisation is who it says it is."
            optional
            width="max-w-40"
          />
          <TextField name="charity_number" label="Registered charity number" optional width="max-w-40" />
        </>
      )}
    </>
  );
}
