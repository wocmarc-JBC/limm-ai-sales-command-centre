const required = process.env.VERCEL_ENV === "production"
  || process.env.LIMM_REQUIRE_PRODUCTION_SCHEMA_GATE === "1"
  || process.argv.includes("--required");

if (!required) {
  console.log("SKIP: production schema deployment gate is only enforced for production builds or an explicit release check.");
  process.exit(0);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("FAIL: production schema deployment gate requires the Supabase URL and a server-only service credential.");
  process.exit(1);
}

const contract = {
  whatsapp_followup_consents: ["company_id","lead_id","category","status","consented_at","source","evidence","recorded_by","updated_at"],
  profiles: ["id", "email", "full_name", "role", "active"],
  leads: ["id", "client_name", "phone", "last_client_message", "updated_at", "intake_profile", "conversation_intent", "lead_eligible", "conversation_route", "intent_confidence", "intent_reason_codes", "intent_classifier_version", "intent_manual_override", "intent_classified_at", "non_sales_acknowledged_at", "latest_unanswered_question", "conversation_safety_state", "first_operator_response_at", "bot_paused", "bot_paused_at", "bot_paused_by", "bot_pause_reason", "needs_marcus"],
  lead_messages: ["id", "lead_id", "direction", "channel", "body", "safe_to_send", "provider_message_id", "provider_timestamp", "whatsapp_status", "metadata", "created_at"],
  audit_logs: ["id", "actor", "actor_type", "actor_name", "actor_email", "actor_id", "action", "entity_type", "entity_id", "summary", "metadata", "created_at"],
  whatsapp_conversation_reply_leases: ["lead_id", "owner_token", "lease_expires_at", "cooldown_until", "pending_inbound_count", "last_inbound_at", "updated_at"],
  whatsapp_reply_reservations: ["id", "lead_id", "owner_token", "inbound_provider_message_id", "reply_signature", "reservation_bucket", "status", "outbound_provider_message_id", "failure_reason", "reserved_at", "completed_at"],
  inbox_assignments: ["lead_id", "assigned_profile_id", "assigned_name", "claimed_at", "lease_expires_at", "updated_at", "version"],
  inbox_internal_notes: ["id", "lead_id", "body", "mentions", "created_by", "created_by_name", "created_at", "edited_at"],
  operational_trace_events: ["id", "trace_id", "lead_id", "event_name", "stage", "status", "duration_ms", "provider_message_id_hash", "error_code", "metadata", "created_at"],
  ai_reply_quality_events: ["id", "lead_id", "message_id", "trace_id", "model_version", "prompt_version", "planner_version", "reply_signature", "primary_move", "quality_scores", "decision", "metadata", "created_at"],
  operator_product_events: ["id", "event_name", "actor_id", "lead_id", "session_id", "duration_ms", "metadata", "created_at"],
  api_rate_limit_windows: ["key_hash", "window_started_at", "request_count", "updated_at"],
  whatsapp_webhook_failures: ["id", "provider_message_id_hash", "sender_phone", "message_body", "message_type", "provider_timestamp", "failure_stage", "error_code", "safe_reason", "message_metadata", "attempt_count", "first_failed_at", "last_failed_at", "recovered_at", "recovered_lead_id", "expires_at"],
  whatsapp_inbound_jobs: ["id", "provider_message_id", "message", "status", "attempt_count", "max_attempts", "available_at", "locked_at", "completed_at", "last_error_code", "result", "manual_requeue_count", "last_started_at", "last_finished_at", "last_error_at", "dead_lettered_at", "created_at", "updated_at"],
  whatsapp_inbound_job_attempts: ["id", "job_id", "attempt_number", "started_at", "finished_at", "outcome", "error_code", "duration_ms", "lease_recovered", "created_at"],
  reliability_heartbeats: ["service_name", "status", "last_started_at", "last_succeeded_at", "last_failed_at", "duration_ms", "metadata", "updated_at"],
  reliability_dispatches: ["id", "service_name", "request_id", "status", "error_code", "requested_at"],
  client_file_recovery_runs: ["id", "run_type", "status", "destination", "source_object_count", "processed_object_count", "verified_object_count", "copied_object_count", "failed_object_count", "source_bytes", "copied_bytes", "manifest_key", "manifest_sha256", "error_code", "metadata", "inventory_snapshot_at", "batch_count", "last_progress_at", "continuation_required", "lease_token", "lease_expires_at", "started_at", "completed_at", "created_at"],
  client_file_recovery_items: ["id", "run_id", "lead_file_id", "storage_bucket", "storage_path", "mime_type", "expected_size_bytes", "observed_size_bytes", "expected_sha256", "observed_sha256", "backup_object_key", "status", "error_code", "source_uploaded_at", "attempt_count", "last_attempt_at", "checked_at"],
  reliability_incidents: ["id", "fingerprint", "incident_type", "component", "severity", "status", "title", "safe_summary", "first_detected_at", "last_detected_at", "acknowledged_at", "acknowledged_by", "resolved_at", "occurrence_count", "notification_count", "last_notified_at", "metadata", "created_at", "updated_at"],
  database_recovery_runs: ["id", "external_run_id", "run_type", "status", "provider", "artifact_sha256", "artifact_size_bytes", "source_backup_id", "isolated_restore", "schema_checks_passed", "row_checks_passed", "error_code", "metadata", "started_at", "completed_at", "created_at"],
  lead_files: ["id", "storage_bucket", "storage_path", "content_sha256", "integrity_status", "integrity_verified_at"],
  human_handoff_events: ["id", "lead_id", "dedupe_key", "reasons", "latest_message_preview", "trace_id", "status", "provider", "provider_message_id", "error_code", "attempt_count", "first_triggered_at", "last_triggered_at", "sent_at", "created_at", "updated_at"]
};

const requiredTables = ["lead_ai_decisions", "appointments", "appointment_rules", "appointment_slots", "appointment_holds", "followups", "approval_requests", "settings", "message_templates", "lead_outcomes", "client_files", "quotation_readiness", "lead_files", "lead_upload_links", "quotation_packages", "project_accounts", "payment_records", "monthly_targets"];

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.round(parsed)));
}

const timeoutMs = boundedInteger(process.env.SUPABASE_VERIFY_TIMEOUT_MS, 20_000, 5_000, 60_000);
const maxAttempts = boundedInteger(process.env.SUPABASE_VERIFY_ATTEMPTS, 2, 1, 3);
const retryDelayMs = boundedInteger(process.env.SUPABASE_VERIFY_RETRY_DELAY_MS, 500, 100, 2_000);
const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/json" };
const retryableStatus = (status) => status === 408 || status === 429 || status >= 500;
const retryableError = (error) => error instanceof Error && (error.name === "AbortError" || error.name === "TypeError");
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function request(path, init = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${url}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: controller.signal });
      if (retryableStatus(response.status) && attempt < maxAttempts) {
        await response.arrayBuffer().catch(() => undefined);
        await delay(retryDelayMs * attempt);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (!retryableError(error) || attempt >= maxAttempts) throw error;
      await delay(retryDelayMs * attempt);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError ?? new Error("schema_gate_request_failed");
}

async function checkTable(table, columns) {
  const response = await request(`/rest/v1/${table}?select=${encodeURIComponent(columns.join(","))}&limit=1`);
  if (!response.ok) throw new Error(`table_contract_failed:${table}:${response.status}`);
}
async function checkRpc(name) {
  const response = await request(`/rest/v1/rpc/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  if (!response.ok) throw new Error(`rpc_contract_failed:${name}:${response.status}`);
  if (await response.json() !== true) throw new Error(`rpc_contract_not_ready:${name}`);
}
async function checkRpcAvailable(name) {
  const response = await request(`/rest/v1/rpc/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  if (!response.ok) throw new Error(`rpc_contract_failed:${name}:${response.status}`);
}

try {
  for (const [table, columns] of Object.entries(contract)) await checkTable(table, columns);
  for (const table of requiredTables) await checkTable(table, [table === "settings" ? "key" : "id"]);
  // Validate the service-only company scope and JSON selectors used by the permission flow.
  await checkTable("leads", ["company_id","companies!inner(slug)","whatsapp_followup_consents(lead_id,company_id,category,status,source,consented_at,updated_at)"]);
  await checkTable("lead_messages", ["direction","ask:metadata->>followupConsentPrompt","capture:metadata->>consentCaptureVersion"]);
  await checkRpc("whatsapp_conversation_concurrency_schema_ready");
  await checkRpc("world_class_operations_schema_ready");
  await checkRpc("client_file_resumable_backup_schema_ready");
  await checkRpc("human_handoff_reliability_schema_ready");
  await checkRpcAvailable("get_whatsapp_queue_health");
  console.log(`PASS: production schema deployment gate verified ${Object.keys(contract).length + requiredTables.length} tables and 5 readiness contracts with up to ${maxAttempts} bounded attempts.`);
} catch (error) {
  const reason = error instanceof Error ? (error.name === "AbortError" ? `schema_gate_timeout_after_${maxAttempts}_attempts` : error.message) : "schema_gate_failed";
  console.error(`FAIL: production schema deployment gate blocked this build (${reason.slice(0, 160)}).`);
  process.exit(1);
}
