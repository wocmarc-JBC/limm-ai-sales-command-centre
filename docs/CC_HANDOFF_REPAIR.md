# Operator alerts, attachments and reply checks

## Implementation blueprint

Keep one sales planner and one sales move per turn. Merge customer statements and trusted CRM history. Handle direct questions before intake. Treat budget as context, avoid broad questions on serious landed A&A, and use only current, verified evidence for file-status answers. Keep internal placeholders out of replies. A model can classify an attachment but cannot write a separate reply or initiate contact. Failures must leave work visible to staff.

Repair email delivery to the operator using the existing Resend connection. Verify a single synthetic notification in the authenticated operator mailbox. Never use a client address. Keep the hourly backup, administrative holds and failed provider history. Record provider acceptance separately from mailbox verification. Test invalid provider responses, missing settings, access boundaries, duplicate handling and failed persistence before publishing.

Add tests before enabling changed reply behaviour. Freeze the original low-rated set and check its real intent, including deliberate silence on inappropriate solicitations. Test attachment contents against synthetic files and permitted stored project evidence. Re-run the complete chronological historical evaluation with a separate tone and appropriateness check. Retain the minimum 9/10 gate and reject any critical failure. Keep the pinned gateway stable through all checks. Leave WhatsApp webhook and send payload, price guide, voice transcription, calendar, auth, environment settings and Supabase schema untouched. No automatic outreach, customer-facing tests or retrospective resends.

## Evidence for enquiry-v17.5

On 25 December 2026, one diagnostic sent through the production email transport was accepted with a provider receipt and independently observed in the operator inbox. No personal details were included. The live handler reserves each alert, uses a stable idempotency key, and reads back the persisted provider result for the correct lead. Provider acceptance does not prove future inbox delivery. Keep the CRM staff queue and hourly backup. Do not replay historical failures.

The historical replay used 645 turns in 156 conversations. The independent AI reviewer scored the overall mean 9.7845/10, the buyer mean 9.881/10 and the lowest required average 9.7383/10. Critical failures totalled 0. There were 20 individual scores below eight, including 5 of the 25 previously flagged decisions. The frozen subset recorded 0 inappropriate sales actions. The reviewer now sees the proposed CRM destination for every turn as well as the proposed chat action and handoff. The rubric and minimum score are unchanged. Calibration checks both a wrongly suppressed buyer and a seller receiving a pitch. Score changes cannot be attributed solely to better writing. Neither replay nor a provider receipt is evidence of a delivered WhatsApp message.

Visual checks examined 24 image previews and 2 PDF first-page previews. Only verified, in-scope files can be opened. Other files are omitted or left for review. A restricted label is not a technical assessment. The waveform, full PDF text, names and storage locations are never used as visual labels. The email and database tests use isolated transports. Two synthetic plan formats are checked against the vision model. Each build checks the PDF assets on the normal webhook and the retry path.

Before repinning, match the verified commit, runtime health and source digest. Preserve the prior immutable upstream pin for rollback. Confirm genuine delivery from a naturally occurring inbound, its recorded send and a matching delivered or read status. Do not use customers as test recipients.
