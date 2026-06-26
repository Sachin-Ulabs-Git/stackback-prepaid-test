import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate, useSubmit, useFetcher } from "@remix-run/react";
import { useState } from "react";
import { Page, Card, DataTable, Badge, Button, InlineStack, Text, BlockStack, Tabs, Banner } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { getTemplatesWithCustomizations, resetToGlobalTemplate } from "../services/email-templates.server";
import {
  getWhatsappTemplatesWithCustomizations,
  syncWhatsappTemplateStatuses,
} from "../services/whatsapp/templates.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  // WhatsApp templates are global canonical content — merchants can view/copy them
  // even without an active connection. (Approval status stays "Not submitted" until
  // they connect and sync.)
  const [templates, whatsappTemplates] = await Promise.all([
    getTemplatesWithCustomizations(shop),
    getWhatsappTemplatesWithCustomizations(shop),
  ]);

  return json({ templates, whatsappTemplates });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("action");

  if (intent === "reset") {
    // Email-only: WhatsApp templates are global, no per-store editing/reset.
    const key = String(formData.get("key"));
    await resetToGlobalTemplate(session.shop, key);
    return json({ success: true });
  }

  if (intent === "sync_whatsapp") {
    const result = await syncWhatsappTemplateStatuses(session.shop);
    return json({ success: true, sync: result });
  }

  return json({ success: false, error: "Invalid action" }, { status: 400 });
};

type SyncResult =
  | { supported: false; reason: string }
  | { supported: true; synced: number; counts: { approved: number; pending: number; rejected: number; other: number } };

const formatType = (type: string) =>
  type.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

function approvalBadge(status: string | null) {
  if (status === "APPROVED") return <Badge tone="success">Approved</Badge>;
  if (status === "REJECTED") return <Badge tone="critical">Rejected</Badge>;
  if (status === "PENDING") return <Badge tone="attention">Pending</Badge>;
  return <Badge>Not submitted</Badge>;
}

export default function NotificationTemplates() {
  const { templates, whatsappTemplates } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const submit = useSubmit();
  const syncFetcher = useFetcher<{ success: boolean; sync?: SyncResult }>();
  const [selectedTab, setSelectedTab] = useState(0);

  const syncing = syncFetcher.state !== "idle";
  const syncResult = syncFetcher.data?.sync;

  const runSync = () => {
    const fd = new FormData();
    fd.append("action", "sync_whatsapp");
    syncFetcher.submit(fd, { method: "post" });
  };

  const handleReset = (templateType: string) => {
    const formData = new FormData();
    formData.append("action", "reset");
    formData.append("key", templateType);
    submit(formData, { method: "post" });
  };

  const emailRows = templates.map((t) => [
    t.name,
    formatType(t.template_type),
    t.hasShopCustomization ? <Badge tone="info">Customized</Badge> : <Badge>Default</Badge>,
    <InlineStack gap="200">
      <Button size="slim" onClick={() => navigate(`/app/email-template/${t.id}`)}>
        Edit
      </Button>
      <Button size="slim" onClick={() => navigate(`/app/email-template/${t.id}/preview`)}>
        Preview
      </Button>
      {t.hasShopCustomization && (
        <Button size="slim" tone="critical" onClick={() => handleReset(t.template_type)}>
          Reset to default
        </Button>
      )}
    </InlineStack>,
  ]);

  const waRows = whatsappTemplates.map((t) => [
    t.name,
    formatType(t.event_key),
    approvalBadge(t.effectiveApprovalStatus ?? null),
    <Button size="slim" onClick={() => navigate(`/app/whatsapp-template/${t.id}/copy`)}>
      Copy
    </Button>,
  ]);

  const tabs = [
    { id: "email", content: "Email", panelID: "email-panel" },
    {
      id: "whatsapp",
      content: "WhatsApp",
      panelID: "whatsapp-panel",
    },
  ];

  return (
    <Page title="Notification Templates">
      <BlockStack gap="400">
        <Card padding="0">
          <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab}>
            <div style={{ padding: "16px" }}>
              {selectedTab === 0 && (
                <BlockStack gap="300">
                  <Text as="p" variant="bodyMd">
                    Transactional email templates for subscription events. Edit any template for your store;
                    reset returns it to the default.
                  </Text>
                  <DataTable
                    columnContentTypes={["text", "text", "text", "text"]}
                    headings={["Name", "Type", "Status", "Actions"]}
                    rows={emailRows}
                    footerContent={`${templates.length} templates`}
                  />
                </BlockStack>
              )}
              {selectedTab === 1 && (
                <BlockStack gap="300">
                  <InlineStack align="space-between" blockAlign="center">
                    <Text as="p" variant="bodyMd">
                      Canonical WhatsApp template content. Copy the body into Meta (or your BSP) for approval.
                      Use Sync to pull the latest approval status.
                    </Text>
                    <Button onClick={runSync} loading={syncing}>
                      Sync from Meta
                    </Button>
                  </InlineStack>
                  {syncResult && (
                    syncResult.supported ? (
                      <Banner tone="success">
                        <Text as="p">
                          Synced {syncResult.synced} template(s): {syncResult.counts.approved} approved ·{" "}
                          {syncResult.counts.pending} pending · {syncResult.counts.rejected} rejected
                          {syncResult.counts.other ? ` · ${syncResult.counts.other} other` : ""}.
                        </Text>
                      </Banner>
                    ) : (
                      <Banner tone="warning">
                        <Text as="p">{syncResult.reason}</Text>
                      </Banner>
                    )
                  )}
                  <DataTable
                    columnContentTypes={["text", "text", "text", "text"]}
                    headings={["Name", "Event", "Approval", "Actions"]}
                    rows={waRows}
                    footerContent={`${whatsappTemplates.length} templates`}
                  />
                </BlockStack>
              )}
            </div>
          </Tabs>
        </Card>
      </BlockStack>
    </Page>
  );
}
