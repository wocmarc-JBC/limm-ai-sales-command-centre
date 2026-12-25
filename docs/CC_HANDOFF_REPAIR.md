# Operator alerts, attachments and reply checks

## Implementation blueprint

Keep one sales planner and one sales move per turn. Merge customer statements and trusted CRM history. Handle direct questions before intake. Treat budget as context, avoid broad questions on serious landed A&A, and use only current, verified evidence for file-status answers. Keep internal placeholders out of replies. A model can classify an attachment but cannot write a separate reply or initiate contact. Failures must leave work visible to staff.

Repair email delivery to the operator using the existing Resend connection. Verify a single synthetic notification in the authenticated operator mailbox. Never use a client address. Keep the hourly backup, administrative holds and failed provider history. Record provider acceptance separately from mailbox verification. Test invalid provider responses, missing settings, access boundaries, duplicate handling and failed persistence before publishing.

Add tests before enabling changed reply behaviour. Freeze the original low-rated set and check its real intent, including deliberate silence on inappropriate solicitations. Test attachment contents against synthetic files and permitted stored project evidence. Re-run the complete chronological historical evaluation with a separate tone and appropriateness check. Retain the minimum 9/10 gate and reject any critical failure. Keep the pinned gateway stable through all checks. Leave WhatsApp webhook and send payload, price guide, voice transcription, calendar, auth, environment settings and Supabase schema untouched. No automatic outreach, customer-facing tests or retrospective resends.
