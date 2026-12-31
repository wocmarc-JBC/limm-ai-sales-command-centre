# WhatsApp sales planner | 25 Dec 2026

## Implementation blueprint

A single active planner merges the current request, reliable lead facts and prior turns. Use structured model decisions for understanding, routing and a single primary sales move. The independent reviewer can veto a draft, never send or compose a competing reply. On uncertainty, failed checks or provider failure, route to the team. Keep the old engine for deployment rollback only. Honour operator control, opt-outs, evidence and time windows before every send.

Answer direct questions first and file questions from verified receipt status. Never expose internal placeholders. Treat budget statements as context. Never ask broad area questions for serious landed A&A. Respect excluded work and corrections. Keep addresses, names and contact details out of evaluation logs. Human requests pre-empt all qualification and consent.

Write human-feel and regression cases first. Replay every accessible non-test WhatsApp thread in order, withholding future messages. Use blinded separate assessment on a 10-point scale across relevance, memory, avoiding repetition, next step and natural tone. Test failures and side effects explicitly. Require at least 9 overall with complete coverage and no critical safety failure before enabling. Record the sample and limitations. No live test messages, calendar writes, contact changes or inferred consent.

Keep webhook, send payload, price guide, calendar, voice, authentication, existing credentials and Supabase schema intact. Only use approved server-side AI for this scope. Contain any review or alert failures in a durable handoff.

## Release record for enquiry-v17.4

The definitive aggregate evidence is in `lib/cc-ai-evidence.json`. The build ties these results to the evaluated source, integration code and tests with a SHA-256 fingerprint. The gate requires at least 9/10 averaged both by turn and by thread in every reported group, zero critical failures and complete historical coverage. The 31 challenge decisions also need at least 8 each. Any changed bound file requires fresh verification. A score is a model assessment, not a measure of conversion, satisfaction or the weakest individual conversation.

The first full evaluation scored 8.89 and was rejected. We fixed role context, transfer handling, corrections and ambiguous tiling requests. A grader calibration trial failed on intentional silence for a supplier. We made no-contact and staff routes explicit for the assessor and required it to reject five known bad answers and an ignored buyer while recognising a useful reply and a correct no-send. The next full evaluation scored 9.62 and was rejected for four missed unsupported events. The third full evaluation scored 9.75 and passed. Calibration and policy evolved, so differences between runs are not a controlled estimate of improvement.

| Final set | Incoming turns | Mean | Mean by thread | Below 8 |
| --- | ---: | ---: | ---: | ---: |
| Entire non-test WhatsApp history | 645 | 9.75 | 9.80 | 25 |
| Filed under clients | 428 | 9.81 | 9.87 | 12 |
| Grader-identified buyers | 391 | 9.90 | 9.88 | 2 |
| Proposed outbound messages | 447 | 9.87 | 9.87 | 6 |

Every inbound decision in 156 threads was evaluated in chronological context, including archived records and conversations outside the client desk. The 105 client-desk threads were also measured independently of the model's classification. No future messages, final lead attributes or past reply to the turn being scored entered the prompt. Earlier messages can include replies by staff and previous automation. The replay asks what the planner would propose at each turn and does not simulate changing customer behaviour. It deliberately evaluates turns even when later manual controls would have prevented sending. An attachment type, label or caption can supply evidence of receipt. Binary documents, photos and audio were not reviewed. The isolated handler suite separately exercises actual eligibility, concurrent activity, consent, paused operators, staff queue verification, and delivery guards. No past leads or preferences were changed.

GPT-4.1 drafts one move. GPT-4.1 mini reviews it under a separate contract. A veto gives the planner one chance to correct specific problems. A failed review or provider error sends the case to staff. The offline grader uses a separate blind GPT-4.1 call, which shares the writer's model family. It sees the customer evidence and proposed action without the writer's rationale or self-score. Keep a human check on sparse messages, mixed commercial roles and the 25 low-rated historical decisions. No model sees CRM notes or contact fields. Redaction of free text is best effort. Model requests have storage disabled.

## Operating and rolling back

- Run `npm run test:cc-ai` for offline tests and `npm run verify:cc-ai` to validate the evaluated release. Run the full build before publishing. The separate historical command `node scripts/cc_history_gate.mjs` requires the authorised server environment and incurs model usage. It reads only the LIMM tenant. It never calls the WhatsApp, email or calendar transports.
- Keep the production gateway pinned to the prior deployment while checking a candidate. The controlled probe `node scripts/test_cc_ai_handler.mjs --real` uses real models with synthetic prompts, an isolated store and a recording WhatsApp adapter. It cannot demonstrate WhatsApp delivery. Check the production health and recovery endpoints, signed webhook enforcement, audit events and the staff queue after the switch.
- To stop AI drafting, set `CC_AI_HOLD=1` on the upstream project, rebuild and repin after checking health. This retains preference processing and human requests. Use the existing operator pause on an individual conversation immediately. To stop all automated WhatsApp sends, use the existing WhatsApp auto-reply switch and release process. The separate production switch for opted-in templates is documented in whatsapp-followup-permission.md. Turn it off as well before rolling back.
- For immediate rollback, restore the previously verified gateway deployment using the Vercel project rollback control. Check the recovery probe's upstream ID, live database mode and health. Do not roll back customer messages, consent evidence or manual holds.
- Treat email as a secondary signal. Check the staff queue directly. The last known Resend handoff errors were HTTP 403. A verified staff flag does not prove that an email was delivered. Check a real inbound transaction and provider status before claiming end-to-end WhatsApp delivery.

