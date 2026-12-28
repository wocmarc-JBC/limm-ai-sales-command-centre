# WhatsApp enquiry follow-up permission

## Implementation blueprint

The single sales planner uses the merged conversation and lead context and chooses one primary sales move. No second composer, fallback or separate permission message will run. Offer optional enquiry updates once at the first suitable reply to a verified new buyer. Use a distinct opt-in keyword alongside project questions so a project answer cannot grant permission. Answer direct questions first, including verified file or floor plan status. Treat a budget as context, never a price question. Keep the serious landed A&A rules and never default to asking about main areas. No internal labels or placeholders belong in replies.

Only a verified, new renovation customer can be asked. Persist the prompt marker with the actual outbound, follow the existing delivery checks and capture an explicit, contextual response with its evidence in the existing service-only register. Keep negative preferences sticky. Exclude suppliers, workers, ambiguous senders, paused bots and closed cases from prompting. Handle withdrawals even on paused conversations. Permission does not change the 24-hour rule, enable a scheduler or authorize unrelated marketing.

Update replay and human-feel checks before updating the planner. Exercise the handler, duplicate protection, opt-outs, unrelated replies, role changes, failed reads and writes. Keep the webhook contract, sender payload, environment values, price guide, calendar, voice transcription, auth and Supabase schema intact. Preserve the WhatsApp reply context ID from signed input to reject answers quoting a different question.

## Operating the release

A new WhatsApp enquiry that starts on this release can receive one optional line in the first suitable reviewed buyer reply. The coordinator answers the enquiry first and can ask one project question. Customers can opt in by replying YES UPDATES or 同意跟进 in a separate text. A project answer, including yes, no or OK, does not register permission. No updates or STOP withdraws it. A buyer who first sends a greeting can receive the offer once their project is clear. Staff holds, corrections, unsuitable moments, unclear senders, prior choices and prior prompts suppress the offer. The reviewer checks the entire reply and can veto the offer.

There is no backfill, separate outbound request or bypass of the service window. Earlier conversations keep the existing review flow. Only an unambiguous standalone permission question accepts a direct yes or no as its next answer. The keyword can follow customer project details before another outbound reply. It requires the same lead and business number, an authenticated text reply, provider timing within 24 hours, and a matching prompt. A quoted answer must point to the prompt. An unquoted positive reply needs confirmed delivery or read status. A late delivery receipt can reconcile the choice. A forwarded message, missing context or unrecognized command never grants permission.

An unclear acknowledgement or silence grants nothing. The service-only register links an explicit choice to the stored messages and their timestamps. A subsequent STOP or clear withdrawal supersedes permission. An automatic affirmative cannot overwrite a recorded choice. Review any change of mind manually in the template follow-up panel with fresh evidence. Only the existing renovation enquiry follow-up template is eligible. All existing approval, delivery, role, timing and scheduling controls still apply.

Run `npm run test:cc-ai`, `npm run test:followup-consent`, `npm run test:sender-roles`, the template suites, the audit and the production build. Tests use synthetic conversations and an offline transport. Inspect `/api/whatsapp/health` for the version, permission and role checks, worker state, database and webhook checks. The production build verifies the service table and relationships. Reconcile real choices against the answer reference in the register and the opt-in or opt-out audit. Delivery of an approved template requires independent provider evidence.

To stop asking, set the server-side switch `WHATSAPP_FOLLOWUP_CONSENT_ENABLED=false` and redeploy the application and its pinned gateway. Continue accepting withdrawals and answers to questions already sent. For a rollback, disable automatic template sends first if enabled, restore the last verified gateway and app release together, and check health and queue state. Preserve existing messages, audit and preferences. Review any answers received during the rollback manually before any follow-up.

## Template choices

Keep the approved plain message available while the optional three-button variant is under review. Select the new variant only when Meta approves the expected language, category, copy and ordered quick replies. The previewed template must match the one sent. A “Yes, please” template response continues the enquiry and never grants new permission. “Contact me later” is visible in the conversation and holds template sends until the customer next messages. “No longer interested” records a withdrawal.

Run `node scripts/test_followup_choices.mjs` to check template selection, delivery payloads and button interpretation with no network.
