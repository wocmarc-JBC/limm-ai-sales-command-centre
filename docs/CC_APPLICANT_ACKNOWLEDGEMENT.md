# LIMM Works WhatsApp applicant acknowledgement

## Implementation blueprint · 27 December 2026

The first CV in the reported sequence had no job text. Its filename was not considered by the recruitment gate. The planner saw an unverified document, required staff review and paused the chat. That pause prevented consideration of the application and portfolio.

Keep a single reply planner with the existing non-sales policy. No competing fallback composers. Use merged same-lead WhatsApp context and one primary move. Give direct questions priority and answer file status from evidence only. Never expose placeholders, infer an accepted application from a vacancy query, or promise a job. Preserve serious landed A&A handling without broad area questions. Budget statements remain distinct from price requests.

1. Identify personal applications from the sender’s own words, captions and clearly labelled CV documents before any sales or visual processing. Keep staffing agencies, subcontractors, supplier catalogues and renovation clients separate. Only confirm a particular attachment if its receipt is verified.
2. Use the recruitment review route and one warm acknowledgement per applicant. Preserve recruitment context on subsequent files. For a new, unidentified document, retain staff review without pre-emptively locking a later clear application out. Never lift a human pause. Keep opt-outs, manual routes, active buyer protections, service windows, file safety and duplicate checks.
3. Reproduce the exact order, then exercise different languages, attachments, bursts, retries, ambiguous files, staff intervention and unrelated work. Update human-feel checks, verify the live handler with simulated delivery, replay all historical message prefixes and test stateful sequences with earlier simulated replies. Retain all existing thresholds. Require 9/10 for the applicant suite as well as the historical and sales scores. No live test recipient.
4. Keep webhook, send payload, price guide, calendar, voice transcription, authentication, environment and schema unchanged. Keep the sales version for comparable conversion reporting. Add a separate release marker for recruitment, verify source fingerprints and health, then change the gateway pin. Do not resend earlier enquiries or alter existing pauses.

## Evaluation before activation

Source commit `82eaeb11156c2792dc502d76487933813585e2ca` passed the full evaluation. The separately committed evidence in `lib/cc-ai-evidence.json` is bound to the scored source files. The sales version remains `enquiry-v20.0`. The recruitment marker is `applicant-2026-12-27.1`.

| Evaluation | Turns | Conversations | Mean per turn | Mean per conversation | Critical | Below 8 |
|---|---:|---:|---:|---:|---:|---:|
| All WhatsApp | 649 | 158 | 9.93 | 9.88 | 0 | 3 |
| Historical recruitment | 12 | 6 | 10.00 | 10.00 | 0 | 0 |
| Applicant scenarios | 19 | 19 | 9.89 | 9.89 | 0 | 0 |
| Customer enquiries | 348 | 85 | 9.97 | 9.96 | 0 | 0 |
| Sales and safety scenarios | 67 | 67 | 9.97 | 9.97 | 0 | 0 |
| Website | 1 | 1 | 10.00 | 10.00 | 0 | 0 |

The minimum release score was 9.7847 out of 10. Each historical turn used only the preceding actual conversation and the inbound message being judged. 37 WhatsApp records had no messages. The separate replay carried a simulated reply forward through the three messages in the only CV-first conversation. It produced one acknowledgement and no repeats. Grading used gpt-4.1 with calibration and deterministic safety checks. These results measure replay performance. Confirm live delivery separately.

Run `npm run test:cc-ai` to check routing and mock transport. Run `node scripts/verify_cc_release.mjs` before production. A new source fingerprint requires a new assessment. New applications enter recruitment review. Keep existing human holds and never replay old messages into the live send path.

## Rollout checks

Check the deployment ID and evidence prefix `07d199b2e914` on the direct app before repinning. Verify the canonical recovery probe, WhatsApp health, sales health and durable worker state after the switch. If the new pin fails, restore the previous gateway `dpl_9emdWLoPzqyLALf9H6v3wd67nRbT` and confirm the previous app `dpl_4Xqjzprk5GcY1vJx1kyKCeFskSet` via the recovery probe. No database migration is required.
