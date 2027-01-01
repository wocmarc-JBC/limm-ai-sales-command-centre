import { expect, test } from "@playwright/test";

test.describe("manual send status reconciliation (mock only)", () => {
  test.skip(!["true", "1"].includes(process.env.QA_E2E_MODE ?? ""), "Requires isolated mock/QA mode.");

  test("a timed-out send remains pending, then adopts the matching server receipt", async ({ page }) => {
    test.setTimeout(75_000);
    let sendCalls = 0;
    let attempt: { leadId: string; body: string; clientTempId: string } | undefined;
    let confirmed = false;
    const messageBody = "QA test: check original send confirmation";
    await page.route("**/api/inbox/send", async (route) => {
      sendCalls++;
      attempt = route.request().postDataJSON();
      // Do not call the server or provider. Keep the browser waiting until its real timeout.
      await new Promise((resolve) => setTimeout(resolve, 22_000));
      await route.abort().catch(() => undefined);
    });
    await page.route("**/api/inbox/conversations/*", async (route) => {
      const response = await route.fetch();
      const result = await response.json();
      const conversation = result?.conversation;
      if (!conversation?.lead?.id) {
        await route.fulfill({ response, json: result });
        return;
      }
      const now = new Date();
      conversation.serviceWindow = {
        status:"open", canSendFreeform:true, providerOpenedAt:now.toISOString(),
        expiresAt:new Date(+now + 86_400_000).toISOString(), remainingSeconds:86_400, reason:"open"
      };
      if (confirmed && attempt && conversation.lead.id === attempt.leadId) {
        conversation.messages = [...(conversation.messages ?? []), {
          id:"11111111-1111-4111-8111-111111111122", leadId:attempt.leadId, direction:"outbound",
          channel:"whatsapp", body:attempt.body, safeToSend:true, providerMessageId:"wamid.qa.delayed",
          whatsappStatus:"accepted", createdAt:now.toISOString(),
          metadata:{manualReply:true,clientTempId:attempt.clientTempId}
        }];
      }
      await route.fulfill({ response, json:result });
    });
    await page.goto("/inbox", {waitUntil:"domcontentloaded"});
    const rows=page.getByTestId("inbox-chat-row");
    await expect(rows.nth(1)).toBeVisible();
    await rows.nth(1).getByRole("link", {name:/Open conversation with/}).click();
    const composer=page.locator("#manual_reply_body");
    await expect(composer).toBeEnabled();
    await composer.fill(messageBody);
    await page.getByRole("button",{name:"Send",exact:true}).click();
    const bubble=page.getByTestId("inbox-message-bubble").filter({hasText:messageBody});
    await expect(bubble).toHaveCount(1);
    await expect(bubble.getByText("Awaiting confirmation",{exact:true})).toBeVisible({timeout:25_000});
    await expect(bubble.getByText("Retry in composer")).toHaveCount(0);
    await expect(composer).toHaveValue("");
    await composer.fill(messageBody);
    await expect(page.getByRole("button",{name:"Send",exact:true})).toBeDisabled();
    confirmed=true;
    await expect(bubble.getByText("Provider Accepted",{exact:true})).toBeVisible({timeout:15_000});
    await expect(bubble).toHaveCount(1);
    await expect(bubble.getByText("Awaiting confirmation",{exact:true})).toHaveCount(0);
    expect(sendCalls).toBe(1);
  });
});
