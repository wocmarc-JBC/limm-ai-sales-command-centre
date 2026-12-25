import Link from "next/link";
import { InboxWebVitals } from "@/components/InboxWebVitals";
import { HydratedMultiChatInbox } from "@/components/inbox/HydratedMultiChatInbox";
import type { MultiChatConversation, MultiChatSummary } from "@/components/inbox/MultiChatInbox";
import { can } from "@/lib/auth/roles";
import { getCurrentProfile } from "@/lib/auth/session";
import { getShowTestDemoRecordsPreference } from "@/lib/data-visibility-preference";
import { listLeadFilesForLeads } from "@/lib/data/lead-files-repository";
import { getWhatsAppServiceWindowForLead, listLatestLeadMessagesForInbox, listLeadMessagesPage } from "@/lib/data/lead-messages-repository";
import { getLeadById, listInboxLeadCandidates } from "@/lib/data/leads-repository";
import { listInboxAssignments } from "@/lib/data/team-inbox-repository";
import { compareInboxLatestActivity, inboxLeadFallbackActivityAt } from "@/lib/inbox-conversation-order";
import { attachLeadFilesToMessages } from "@/lib/inbox-message-attachments";
import { inboxMessagePreview } from "@/lib/inbox-message-display";
import { inboxLaneFromParam, inboxLaneLabel, leadMatchesInboxLane } from "@/lib/inbox-lanes";
import { getInboxQueueState, latestMeaningfulWhatsAppMessage } from "@/lib/inbox-queue";
import { formatLeadDisplayName } from "@/lib/lead-display";
import { buildLeadFacts, leadFactsLocationLabel } from "@/lib/lead-facts";
import { inboxViewFilterFromParam } from "@/lib/operator-advantage";
import { isActiveProductionLeadForDailyScreens } from "@/lib/production-lead-lifecycle";
import type { Lead, LeadFile, LeadMessage } from "@/lib/types";
import type { InboxAssignment } from "@/lib/operations/contracts";
import { getWhatsAppServiceWindowFromMessages } from "@/lib/whatsapp-service-window";

function latestWhatsAppMessage(messages: LeadMessage[]) {
  return latestMeaningfulWhatsAppMessage(messages);
}

function hasWhatsAppContactOrMessages(lead: Lead, messages: LeadMessage[]) {
  return Boolean(lead.phone?.trim()) || messages.length > 0;
}

function leadLastActivityAt(lead: Lead, messages: LeadMessage[]) {
  return latestWhatsAppMessage(messages)?.createdAt ?? inboxLeadFallbackActivityAt(lead);
}

function buildSummary(lead: Lead, messages: LeadMessage[], files: LeadFile[], assignment?: InboxAssignment): MultiChatSummary {
  const latestMessage = latestWhatsAppMessage(messages);
  const queue = getInboxQueueState(lead, messages);
  const floorPlanReceived = files.some((file) => file.fileStatus !== "voided" && file.fileCategory === "floor_plan");
  const sitePhotosReceived = files.some((file) => file.fileStatus !== "voided" && file.fileCategory === "site_photos");
  return {
    id: lead.id,
    displayName: formatLeadDisplayName(lead),
    phone: lead.phone,
    status: lead.status,
    conversationIntent: lead.conversationIntent ?? "genuine_new_renovation_lead",
    conversationRoute: lead.conversationRoute ?? "sales_lead",
    intentClassified: Boolean(lead.intentClassifiedAt),
    leadEligible: lead.leadEligible !== false,
    intentConfidence: lead.intentConfidence ?? 0,
    botPaused: Boolean(lead.botPaused),
    needsMarcus: Boolean(lead.needsMarcus || lead.bossApprovalNeeded),
    propertyType: lead.propertyType,
    scopeSummary: lead.scopeSummary,
    lastMessagePreview: latestMessage ? inboxMessagePreview(latestMessage) : lead.lastClientMessage || lead.scopeSummary,
    lastActivityAt: latestMessage?.createdAt ?? inboxLeadFallbackActivityAt(lead),
    primaryStatus: queue.primaryStatus,
    unreadCount: queue.unreadCount,
    failedSend: queue.failedSend,
    waitingForClient: queue.waitingForClient,
    waitingForMarcus: queue.waitingForMarcus,
    closedOrDone: queue.closedOrDone,
    floorPlanReceived,
    sitePhotosReceived,
    assignedProfileId: assignment?.assignedProfileId ?? null,
    assignedName: assignment?.assignedName ?? lead.assignedTo ?? "",
    assignmentLeaseExpiresAt: assignment?.leaseExpiresAt ?? null
  };
}

export default async function WhatsAppInboxPage({
  searchParams: searchParamsPromise
}: {
  searchParams?: Promise<{
    lead?: string;
    manualReplyStatus?: string;
    manualReplyError?: string;
    view?: string;
  }>;
}) {
  const searchParams = await searchParamsPromise;
  const auth = await getCurrentProfile();
  if (!auth.authenticated) return null;
  const canManageSpam = Boolean(auth.profile && can(auth.profile.role, "soft_delete_leads"));
  const lane = inboxLaneFromParam(searchParams?.view);
  const nonSalesLane = lane !== "sales";

  const showTestDemoRecords = await getShowTestDemoRecordsPreference();
  // Fetch a bounded cross-route pool, then keep only the selected operational lane.
  // Direct lead links remain recoverable even when their current classification belongs to another lane.
  const pageLeads = await listInboxLeadCandidates({ limit: 200, includeTest: showTestDemoRecords });
  const selectedCandidate = searchParams?.lead ? await getLeadById(searchParams.lead) : null;
  const leads = selectedCandidate && !pageLeads.some((lead) => lead.id === selectedCandidate.id)
    ? [selectedCandidate, ...pageLeads]
    : pageLeads;
  const leadIds = leads.map((lead) => lead.id);
  const [summaryMessagesByLead, assignmentsByLead, allFiles] = await Promise.all([
    listLatestLeadMessagesForInbox(leadIds, 3),
    listInboxAssignments(leadIds),
    listLeadFilesForLeads(leadIds)
  ]);
  const activeLeadPool = leads
    .filter((lead) => {
      const messages = summaryMessagesByLead.get(lead.id) ?? [];
      const directlySelected = searchParams?.lead === lead.id;
      const active = hasWhatsAppContactOrMessages(lead, messages) &&
        (lead.leadEligible === false || isActiveProductionLeadForDailyScreens(lead, messages));
      return active && (directlySelected || leadMatchesInboxLane(lead, lane));
    })
    .sort((a, b) => compareInboxLatestActivity(
      { id: a.id, lastActivityAt: leadLastActivityAt(a, summaryMessagesByLead.get(a.id) ?? []) },
      { id: b.id, lastActivityAt: leadLastActivityAt(b, summaryMessagesByLead.get(b.id) ?? []) }
    ));
  const selectedLeadFromQuery = searchParams?.lead
    ? activeLeadPool.find((lead) => lead.id === searchParams.lead)
    : undefined;
  const firstThirtyActiveLeads = activeLeadPool.slice(0, 30);
  const activeLeads = selectedLeadFromQuery && !firstThirtyActiveLeads.some((lead) => lead.id === selectedLeadFromQuery.id)
    ? [selectedLeadFromQuery, ...firstThirtyActiveLeads.slice(0, 29)]
    : firstThirtyActiveLeads;
  const defaultSelectedLeadId = searchParams?.lead && activeLeads.some((lead) => lead.id === searchParams.lead)
    ? searchParams.lead
    : activeLeads[0]?.id;
  const selectedLead = activeLeads.find((lead) => lead.id === defaultSelectedLeadId);
  const selectedPage = selectedLead
    ? await listLeadMessagesPage(selectedLead.id, 30)
    : { messages: [], hasOlder: false, oldestCursor: null };
  const selectedServiceWindow = selectedLead
    ? await getWhatsAppServiceWindowForLead(selectedLead.id)
    : getWhatsAppServiceWindowFromMessages([]);
  const selectedMessages = selectedLead
    ? attachLeadFilesToMessages(
        selectedPage.messages,
        allFiles.filter((file) => file.leadId === selectedLead.id)
      )
    : [];

  const conversations: MultiChatConversation[] = activeLeads.map((lead) => {
    const summaryMessages = summaryMessagesByLead.get(lead.id) ?? [];
    const selected = lead.id === selectedLead?.id;
    const orderedMessages = selected
      ? selectedMessages
      : [...summaryMessages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const leadFiles = allFiles.filter((file) => file.leadId === lead.id);
    const facts = buildLeadFacts(lead, orderedMessages, leadFiles);
    const summary = {
      ...buildSummary(lead, summaryMessages, leadFiles, assignmentsByLead.get(lead.id)),
      propertyType: facts.propertyType.value || lead.propertyType,
      scopeSummary: facts.scopeSummary.value || lead.scopeSummary,
      floorPlanReceived: facts.floorPlanReceived.value,
      sitePhotosReceived: facts.sitePhotosReceived.value
    };

    return {
      lead,
      summary,
      messages: orderedMessages,
      context: {
        conversationIntent: lead.conversationIntent ?? "genuine_new_renovation_lead",
        conversationRoute: lead.conversationRoute ?? "sales_lead",
        intentClassified: Boolean(lead.intentClassifiedAt),
        leadEligible: lead.leadEligible !== false,
        intentConfidence: lead.intentConfidence ?? 0,
        propertyType: facts.propertyType.value || "Not provided yet",
        scopeSummary: facts.scopeSummary.value || "Scope pending",
        budgetExpectation: facts.budgetExpectation.value || "Not collected yet",
        floorPlanStatus: facts.floorPlanReceived.value ? "Received / available" : "Not received yet",
        sitePhotosStatus: facts.sitePhotosReceived.value ? "Received / available" : "Not received yet",
        referenceImagesStatus: facts.referenceImagesReceived.value ? "Received / available" : "Not received yet",
        appointmentPreference: facts.appointmentPreference.value || "Not provided yet",
        addressOrArea: facts.addressRaw.value || facts.area.value || "Not provided yet",
        postalCode: facts.postalCode.value,
        locationStatus: leadFactsLocationLabel(facts.locationStatus),
        infoCompletenessScore: facts.infoCompletenessScore,
        missingFields: facts.missingFields,
        conflictFields: facts.conflictFields,
        notes: lead.stageNotes || lead.conversationSummary || facts.scopeSummary.value || "No extra notes yet.",
        nextAction: lead.intentClassifiedAt ? facts.nextAction : "Classify conversation history before sales follow-up.",
        nextReason: lead.intentClassifiedAt
          ? facts.nextActionReason
          : "This legacy row has compatibility defaults, not a completed v10.2 intent decision."
      },
      serviceWindow: selected
        ? selectedServiceWindow
        : getWhatsAppServiceWindowFromMessages(orderedMessages),
      hasOlderMessages: selected ? selectedPage.hasOlder : false,
      oldestMessageCursor: selected ? selectedPage.oldestCursor : null,
      auditTrail: []
    };
  }).sort((a, b) => compareInboxLatestActivity(a.summary, b.summary));

  const laneSubtitle = lane === "sales"
    ? "Genuine leads, existing clients and unclear enquiries requiring review"
    : lane === "jobs"
      ? "Recruitment and job-seeker messages kept out of the sales queue"
      : lane === "vendors"
        ? "Suppliers, service providers and partnership outreach"
        : lane === "spam"
          ? "Spam, wrong-number and irrelevant messages"
          : "Jobs, vendors, partnerships and irrelevant conversations";

  return (
    <>
      <InboxWebVitals />
      <header className="mb-3 hidden min-h-11 items-center justify-between gap-3 sm:flex">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-xl font-semibold tracking-[-0.02em] text-command-text sm:text-2xl">{inboxLaneLabel(lane)}</h1>
            <span className="hidden items-center gap-1.5 rounded-full border border-command-green/25 bg-command-green/10 px-2 py-0.5 text-[10px] font-semibold text-command-green sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-command-green" aria-hidden="true" />
              Live
            </span>
          </div>
          <p className="hidden text-[11px] text-command-subtle sm:block">{laneSubtitle}</p>
        </div>
        <nav className="flex shrink-0 items-center gap-1 text-xs font-semibold sm:text-sm" aria-label="Inbox lanes">
          <Link
            href="/inbox"
            className={`inline-flex min-h-10 items-center rounded-xl px-3 py-2 transition ${lane === "sales" ? "bg-command-gold/15 text-command-gold" : "text-command-muted hover:bg-command-card hover:text-command-text"}`}
          >
            Sales
          </Link>
          <Link
            href="/inbox?view=non-sales"
            className={`inline-flex min-h-10 items-center rounded-xl px-3 py-2 transition ${nonSalesLane ? "bg-command-cyan/10 text-command-cyan" : "text-command-muted hover:bg-command-card hover:text-command-text"}`}
          >
            Non-Sales
          </Link>
          {nonSalesLane ? (
            <>
              <Link href="/inbox?view=jobs" className="hidden min-h-10 items-center rounded-xl px-3 py-2 text-command-muted transition hover:bg-command-card hover:text-command-text lg:inline-flex">Jobs</Link>
              <Link href="/inbox?view=vendors" className="hidden min-h-10 items-center rounded-xl px-3 py-2 text-command-muted transition hover:bg-command-card hover:text-command-text lg:inline-flex">Vendors</Link>
              <Link href="/inbox?view=spam" className="hidden min-h-10 items-center rounded-xl px-3 py-2 text-command-muted transition hover:bg-command-card hover:text-command-text lg:inline-flex">Spam</Link>
            </>
          ) : null}
          <Link href={selectedLead ? `/sales-desk?lead=${encodeURIComponent(selectedLead.id)}` : "/sales-desk"} className="inline-flex min-h-10 items-center rounded-xl border border-command-gold/45 px-3 py-2 text-sm font-semibold text-command-gold">Sales Desk</Link>
          <Link href="/leads" className="inline-flex min-h-10 items-center rounded-xl px-3 py-2 text-command-muted transition hover:bg-command-card hover:text-command-text">Leads</Link>
        </nav>
      </header>
      <HydratedMultiChatInbox
        conversations={conversations}
        canManageSpam={canManageSpam}
        operator={{ id: auth.profile!.id, fullName: auth.profile!.fullName, role: auth.profile!.role }}
        realtimeEnabled={auth.mode === "Supabase Mode"}
        initialHasMore={activeLeadPool.length > activeLeads.length}
        initialQueueCursor={activeLeads.at(-1)?.id ?? null}
        selectedLeadId={searchParams?.lead}
        initialFilter={lane === "sales" ? inboxViewFilterFromParam(searchParams?.view) : "All"}
        manualReplyStatus={searchParams?.manualReplyStatus}
        manualReplyError={searchParams?.manualReplyError}
      />
    </>
  );
}
