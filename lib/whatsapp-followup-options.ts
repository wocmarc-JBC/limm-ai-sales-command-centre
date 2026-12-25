// Shared only by the server-side Meta adapter and the signed message parser.
export const CHOICE_TEMPLATE = "limm_renovation_followup_choices_v2";
export const CHOICE_BODY = "Hi, this is LIMM Works. Would you like us to continue with your renovation enquiry and quotation? Choose an option below, or reply STOP to end follow-ups.";
export const OPTIONS = [
  {text:"Yes, please",payload:"limm.enquiry.v2.continue"},
  {text:"Contact me later",payload:"limm.enquiry.v2.later"},
  {text:"No longer interested",payload:"limm.enquiry.v2.stop"}
] as const;
