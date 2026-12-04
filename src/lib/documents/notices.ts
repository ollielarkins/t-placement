// Messages shown once after something on the checks pages has been saved (see FlashNotice
// in src/components/flash.tsx). The key travels in the address as ?notice=<key>.
export const VERIFICATION_NOTICES: Record<string, string> = {
  "safeguarding-lead-saved": "Your safeguarding lead has been saved.",
  "insurance-uploaded": "Your insurance certificate has been uploaded. We will check it.",
  "risk-assessment-uploaded": "Your risk assessment has been uploaded. We will check it.",
  "document-deleted": "The document has been deleted.",
  "sent-for-checking": "We have been asked to check your organisation again.",
};
