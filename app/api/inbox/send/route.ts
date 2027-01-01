import { NextResponse } from "next/server";
import {
  getWhatsAppSendPayloadSummary,
  WhatsAppCloudApiAdapter,
  WhatsAppCloudApiSendError
} from "@/lib/adapters/whatsapp-adapter";
import { requirePermission } from "@/lib/auth/session";
import { createAuditLog } from "@/lib/data/audit-repository";
import { getWhatsAppServiceWindowForLead, saveLeadMessage } from "@/lib/data/lead-messages-repository";
import { getLeadById, markLeadAwaitingClientAfterManualReply, pauseBotForLead } from "@/lib/data/leads-repository";
import { beginVerifiedCompletion, observeVerifiedCompletion } from "@/lib/data/verified-completion-repository";
import { isQaE2EMode, qaE2eSafetyMetadata } from "@/lib/qa-e2e-mode";
import { createTraceId, recordOperationalEvent } from "@/lib/operations/observability";
import { consumeRateLimit, rateLimitHeaders } from "@/lib/operations/rate-limit";
import { whatsappServiceWindowErrorMessage, type WhatsAppServiceWindow } from "@/lib/whatsapp-service-window";

function safeWhatsAppError(error: unknown) {
  if (error instanceof WhatsAppCloudApiSendError) {
    return [
      `Meta status ${error.status}`,
      error.metaCode ? `code ${error.metaCode}` : "",
      error.metaMessage ? error.metaMessage : ""
    ].filter(Boolean).join(" - ");
  }
  return error instanceof Error ? error.message : "Unknown WhatsApp send failure.";
}

function safeInput(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: Request) {
  const permission = await requirePermission("control_bot");
  if (!permission.ok) {
    return NextResponse.json({ ok: false, errorCode: "permission_denied", errorMessage: permission.error || "Permission denied." }, { status: 403 });
  }
  const traceId = createTraceId(request);
  const startedAt = performance.now();
  const actorIdForLimit = permission.auth.profile?.id || "unknown-operator";
  const rate = await consumeRateLimit({ identity: actorIdForLimit, action: "inbox_manual_send", limit: 30, windowSeconds: 60 });
  const responseHeaders = { ...rateLimitHeaders(rate), "X-LIMM-Trace-Id": traceId };
  if (!rate.allowed) {
    await recordOperationalEvent({ traceId, eventName: "whatsapp_manual_send", stage: "rate_limit", status: "degraded", errorCode: "rate_limited" }).catch(() => false);
    return NextResponse.json({ ok: false, errorCode: "rate_limited", errorMessage: "Too many send attempts. Wait briefly and retry." }, { status: 429, headers: responseHeaders });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: false, errorCode: "invalid_json", errorMessage: "Request body must be valid JSON." }, { status: 400 });
  }

  const leadId = safeInput(payload.leadId);
  const body = safeInput(payload.body);
  const clientTempId = safeInput(payload.clientTempId);
  if (!leadId) return NextResponse.json({ ok: false, errorCode: "missing_lead_id", errorMessage: "Lead id is required." }, { status: 400 });
  if (!body) return NextResponse.json({ ok: false, errorCode: "empty_message", errorMessage: "Reply message is empty." }, { status: 400 });

  const lead = await getLeadById(leadId);
  if (!lead) return NextResponse.json({ ok: false, errorCode: "lead_not_found", errorMessage: "Lead was not found." }, { status: 404 });

  const actor = permission.auth.profile?.fullName ?? "Marcus";
  const actorEmail = permission.auth.profile?.email ?? "";
  const actorId = permission.auth.profile?.id ?? null;
  const payloadSummary = getWhatsAppSendPayloadSummary(lead.phone, body);

  if (isQaE2EMode()) {
    const saved = await saveLeadMessage({
      leadId,
      direction: "outbound",
      body,
      safeToSend: false,
      whatsappStatus: "disabled",
      metadata: {
        manualReply: true,
        manualTakeover: true,
        clientTempId,
        inboxJsonApiSend: true,
        qaDryRun: true,
        ...qaE2eSafetyMetadata()
      }
    });
    await createAuditLog({
      actorName: actor,
      actorEmail,
      actorId,
      action: "whatsapp_manual_reply_qa_dry_run",
      entityType: "lead",
      entityId: leadId,
      summary: "QA_E2E_MODE recorded manual WhatsApp reply without external send.",
      metadata: {
        toDigitsLength: payloadSummary.toDigitsLength,
        bodyLength: payloadSummary.bodyLength,
        clientTempIdPresent: Boolean(clientTempId),
        ...qaE2eSafetyMetadata()
      }
    });
    await recordOperationalEvent({ traceId, leadId, eventName: "whatsapp_manual_send", stage: "qa_dry_run", status: "ok", durationMs: performance.now() - startedAt }).catch(() => false);
    return NextResponse.json({
      ok: true,
      dryRun: true,
      leadId,
      messageId: saved.id,
      providerMessageId: "",
      whatsappStatus: "disabled",
      createdAt: saved.createdAt,
      body: saved.body,
      clientTempId
    }, { headers: responseHeaders });
  }

  let serviceWindow: WhatsAppServiceWindow;
  try {
    serviceWindow = await getWhatsAppServiceWindowForLead(leadId);
  } catch (error) {
    serviceWindow = {
      status: "unknown",
      canSendFreeform: false,
      providerOpenedAt: null,
      expiresAt: null,
      remainingSeconds: 0,
      reason: "provider_timestamp_missing"
    };
    console.error("inbox_whatsapp_service_window_lookup_failed", {
      leadId,
      reason: error instanceof Error ? error.message : "unknown"
    });
  }
  if (!serviceWindow.canSendFreeform) {
    const errorCode = serviceWindow.status === "closed"
      ? "whatsapp_service_window_closed"
      : "whatsapp_service_window_unknown";
    const errorMessage = whatsappServiceWindowErrorMessage(serviceWindow);
    await createAuditLog({
      actorName: actor,
      actorEmail,
      actorId,
      action: "whatsapp_manual_reply_service_window_blocked",
      entityType: "lead",
      entityId: leadId,
      summary: "Manual WhatsApp reply was blocked before provider send because Meta's 24-hour customer-service window was not open.",
      metadata: {
        status: serviceWindow.status,
        reason: serviceWindow.reason,
        providerOpenedAt: serviceWindow.providerOpenedAt,
        expiresAt: serviceWindow.expiresAt,
        externalSendAttempted: false,
        bodyLength: payloadSummary.bodyLength
      }
    }).catch(() => null);
    await recordOperationalEvent({
      traceId,
      leadId,
      eventName: "whatsapp_manual_send",
      stage: "service_window_guard",
      status: "ok",
      durationMs: performance.now() - startedAt,
      metadata: { policyOutcome: errorCode, serviceWindowStatus: serviceWindow.status, serviceWindowReason: serviceWindow.reason, externalSendAttempted: false }
    }).catch(() => false);
    return NextResponse.json({
      ok: false,
      errorCode,
      errorMessage,
      leadId,
      clientTempId,
      serviceWindow,
      externalSendAttempted: false
    }, { status: 409, headers: responseHeaders });
  }

  const adapter = new WhatsAppCloudApiAdapter();
  const completionReceipt = await beginVerifiedCompletion({
    actionType: "whatsapp_message",
    entityType: "lead",
    entityId: leadId,
    leadId,
    intent: "Deliver the operator-authored WhatsApp message to the intended lead.",
    expectedPostcondition: {
      providerMessageId: "matching delivery webhook",
      whatsappStatus: ["sent", "delivered", "read"]
    },
    actorType: "boss",
    actorName: actor,
    metadata: { sourceAction: "inbox_manual_send", clientTempId }
  });

  console.info("inbox_whatsapp_manual_reply_payload_summary", {
    leadId,
    phoneNumberIdPresent: payloadSummary.phoneNumberIdPresent,
    toDigitsLength: payloadSummary.toDigitsLength,
    bodyLength: payloadSummary.bodyLength,
    hasMessagingProduct: payloadSummary.hasMessagingProduct,
    hasRecipientType: payloadSummary.hasRecipientType,
    hasTextBody: payloadSummary.hasTextBody,
    graphVersion: payloadSummary.graphVersion,
    clientTempIdPresent: Boolean(clientTempId)
  });

  let sent;
  try {
    await recordOperationalEvent({ traceId, leadId, eventName: "whatsapp_manual_send", stage: "provider_send", status: "started", metadata: { bodyLength: payloadSummary.bodyLength } }).catch(() => false);
    sent = await adapter.sendReply(lead.phone, body);
    if (!sent.providerMessageId) throw new Error("WhatsApp provider response had no message ID.");
  } catch (error) {
    const reason = safeWhatsAppError(error);
    // A transport failure or non-definitive server response cannot establish
    // whether Meta accepted the request. Keep it pending and never invite a retry.
    const definiteRejection = error instanceof WhatsAppCloudApiSendError &&
      error.status >= 400 && error.status < 500 && error.status !== 408;
    const preSendFailure = error instanceof Error &&
      /^(WhatsApp credentials are not configured|WhatsApp recipient is empty|WhatsApp text body is empty)/.test(error.message);
    if (!definiteRejection && !preSendFailure) {
      await observeVerifiedCompletion(completionReceipt, {
        independentlyObserved: false,
        postconditionMatched: false,
        observedEvidence: { providerAccepted: null, deliveryWebhookObserved: false, confirmationPending: true }
      }).catch(() => null);
      const saved = await saveLeadMessage({
        leadId, direction: "outbound", body, safeToSend: false, whatsappStatus: "",
        metadata: {
          manualReply: true, manualTakeover: true, clientTempId, inboxJsonApiSend: true,
          awaitingSendConfirmation: true, completionReceiptId: completionReceipt.receiptId,
          completionStatus: "pending", expectedPostcondition: completionReceipt.expectedPostcondition
        }
      }).catch(() => null);
      await pauseBotForLead(leadId, "Manual WhatsApp reply awaiting provider confirmation; bot paused for human takeover.", actor).catch(() => null);
      await createAuditLog({
        actorName: actor, actorEmail, actorId,
        action: "whatsapp_manual_reply_confirmation_pending", entityType: "lead", entityId: leadId,
        summary: "Manual WhatsApp send outcome is unknown; review provider evidence before retrying.",
        metadata: { clientTempIdPresent: Boolean(clientTempId), persisted: Boolean(saved), noTokenLogged: true }
      }).catch(() => null);
      await recordOperationalEvent({ traceId, leadId, eventName: "whatsapp_manual_send", stage: "provider_send", status: "degraded", durationMs: performance.now() - startedAt, errorCode: "provider_confirmation_pending" }).catch(() => false);
      return NextResponse.json({
        ok: false, errorCode: "provider_confirmation_pending", errorMessage: "Awaiting WhatsApp confirmation. Verify the original attempt before resending.",
        leadId, messageId: saved?.id, whatsappStatus: "", completionStatus: "pending",
        completionReceiptId: completionReceipt.receiptId, createdAt: saved?.createdAt, clientTempId
      }, { status: 202, headers: responseHeaders });
    }
    await observeVerifiedCompletion(completionReceipt, {
      independentlyObserved: true,
      postconditionMatched: false,
      terminalFailure: true,
      failureReason: reason,
      observedEvidence: { providerAccepted: false, providerMessageId: "" }
    }).catch(() => null);
    console.error("inbox_whatsapp_manual_reply_send_failed", {
      leadId,
      reason,
      toDigitsLength: payloadSummary.toDigitsLength,
      bodyLength: payloadSummary.bodyLength,
      clientTempIdPresent: Boolean(clientTempId)
    });

    let failedMessageId = "";
    let failedCreatedAt = new Date().toISOString();
    await saveLeadMessage({
      leadId,
      direction: "outbound",
      body,
      safeToSend: false,
      whatsappStatus: "failed",
      metadata: {
        manualReply: true,
        manualTakeover: true,
        failedBy: actor,
        error: reason,
        clientTempId,
        inboxJsonApiSend: true,
        completionReceiptId: completionReceipt.receiptId,
        completionStatus: "failed",
        expectedPostcondition: completionReceipt.expectedPostcondition,
        noTokenLogged: true,
        noAutoPricing: true,
        noCalendarBooking: true,
        noVoiceTranscription: true
      }
    }).then((message) => {
      failedMessageId = message.id;
      failedCreatedAt = message.createdAt;
    }).catch(() => null);
    await pauseBotForLead(leadId, "Manual WhatsApp reply attempted; bot paused for human takeover.", actor).catch(() => null);
    await createAuditLog({
      actorName: actor,
      actorEmail,
      actorId,
      action: "whatsapp_manual_reply_failed",
      entityType: "lead",
      entityId: leadId,
      summary: "Manual WhatsApp reply failed from the fast inbox send API. Error was shown without exposing secrets.",
      metadata: {
        error: reason,
        toDigitsLength: payloadSummary.toDigitsLength,
        bodyLength: payloadSummary.bodyLength,
        manualTakeover: true,
        inboxJsonApiSend: true,
        clientTempIdPresent: Boolean(clientTempId),
        noTokenLogged: true
      }
    }).catch(() => null);
    await recordOperationalEvent({ traceId, leadId, eventName: "whatsapp_manual_send", stage: "provider_send", status: "failed", durationMs: performance.now() - startedAt, errorCode: error instanceof WhatsAppCloudApiSendError ? `meta_${error.metaCode || error.status}` : "provider_send_failed" }).catch(() => false);
    return NextResponse.json({
      ok: false,
      errorCode: "whatsapp_send_failed",
      errorMessage: reason.slice(0, 220),
      leadId,
      messageId: failedMessageId,
      whatsappStatus: "failed",
      completionStatus: "failed",
      completionReceiptId: completionReceipt.receiptId,
      createdAt: failedCreatedAt,
      clientTempId
    }, { status: 502, headers: responseHeaders });
  }

  await observeVerifiedCompletion(completionReceipt, {
    independentlyObserved: false,
    postconditionMatched: false,
    observedEvidence: {
      providerAccepted: true,
      providerMessageId: sent.providerMessageId || "",
      deliveryWebhookObserved: false
    }
  }).catch(() => null);

  try {
    const saved = await saveLeadMessage({
      leadId,
      direction: "outbound",
      body,
      safeToSend: true,
      providerMessageId: sent.providerMessageId || undefined,
      whatsappStatus: "accepted",
      metadata: {
        manualReply: true,
        manualTakeover: true,
        sentBy: actor,
        mode: sent.mode,
        metaMessageId: sent.providerMessageId || "",
        clientTempId,
        inboxJsonApiSend: true,
        replaySafeJsonPost: true,
        completionReceiptId: completionReceipt.receiptId,
        completionStatus: "pending",
        expectedPostcondition: completionReceipt.expectedPostcondition,
        noAutoPricing: true,
        noCalendarBooking: true,
        noVoiceTranscription: true
      }
    });
    await markLeadAwaitingClientAfterManualReply(leadId, actor);
    await createAuditLog({
      actorName: actor,
      actorEmail,
      actorId,
      action: "whatsapp_manual_reply_provider_accepted",
      entityType: "lead",
      entityId: leadId,
      summary: "Meta accepted the manual WhatsApp reply; verified completion remains pending until a delivery webhook arrives.",
      metadata: {
        providerMessageIdPresent: Boolean(sent.providerMessageId),
        metaMessageId: sent.providerMessageId || "",
        toDigitsLength: payloadSummary.toDigitsLength,
        bodyLength: payloadSummary.bodyLength,
        manualTakeover: true,
        inboxJsonApiSend: true,
        clientTempIdPresent: Boolean(clientTempId),
        noTokenLogged: true
      }
    });
    await recordOperationalEvent({ traceId, leadId, eventName: "whatsapp_manual_send", stage: "persisted", status: "ok", durationMs: performance.now() - startedAt, providerMessageId: sent.providerMessageId, metadata: { bodyLength: payloadSummary.bodyLength } }).catch(() => false);
    return NextResponse.json({
      ok: true,
      leadId,
      messageId: saved.id,
      providerMessageId: sent.providerMessageId || "",
      whatsappStatus: "accepted",
      completionStatus: "pending",
      completionReceiptId: completionReceipt.receiptId,
      createdAt: saved.createdAt,
      body: saved.body,
      clientTempId
    }, { headers: responseHeaders });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Manual reply sent, but the CRM record could not be saved.";
    console.error("inbox_whatsapp_manual_reply_persist_failed", {
      leadId,
      reason,
      providerMessageIdPresent: Boolean(sent.providerMessageId),
      clientTempIdPresent: Boolean(clientTempId)
    });
    await recordOperationalEvent({ traceId, leadId, eventName: "whatsapp_manual_send", stage: "post_send_persistence", status: "degraded", durationMs: performance.now() - startedAt, providerMessageId: sent.providerMessageId, errorCode: "outbound_persist_failed" }).catch(() => false);
    return NextResponse.json({
      ok: false,
      errorCode: "outbound_persist_failed",
      errorMessage: reason.slice(0, 220),
      leadId,
      providerMessageId: sent.providerMessageId || "",
      whatsappStatus: "accepted",
      completionStatus: "pending",
      completionReceiptId: completionReceipt.receiptId,
      clientTempId
    }, { status: 500, headers: responseHeaders });
  }
}
