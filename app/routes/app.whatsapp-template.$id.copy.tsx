import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import { useState } from "react";
import { Page, Layout, Card, BlockStack, InlineStack, Text, Button, Badge } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import {
  getWhatsappTemplateById,
  getActiveWhatsappTemplate,
  getTemplateApprovalStatus,
} from "../services/whatsapp/templates.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const base = await getWhatsappTemplateById(parseInt(params.id!));
  if (!base) throw new Response("Template not found", { status: 404 });

  const tpl = (await getActiveWhatsappTemplate(base.event_key, shop)) ?? base;
  const variableOrder = (tpl.variable_order as string[]) ?? [];
  const schema = (tpl.variables_schema as Record<string, { type: string; example: string }>) ?? {};

  // Sample values in Meta's body-variable order ({{1}}, {{2}}, …).
  const samples = variableOrder.map((field, i) => ({
    index: i + 1,
    field,
    example: schema[field]?.example ?? "",
  }));

  // Button URL as it goes into Meta. For a Dynamic URL button Meta appends its own {{1}}
  // chip to whatever base you enter — so the base must NOT contain {{1}}, or you get a
  // doubled placeholder (…/pay/{{1}}{{1}}). The sample is the FULL example URL Meta asks
  // for under "Add sample URL"; {{1}} is its trailing segment.
  const portalBase = `https://${shop}/apps/stackback-portal`;
  let button: { type: "URL"; label: string; url: string; sample: string | null } | null = null;
  if (tpl.cta_label) {
    if (tpl.cta_url_type === "payment") {
      button = { type: "URL", label: tpl.cta_label, url: `${portalBase}/pay/`, sample: `${portalBase}/pay/subscription/123/2` };
    } else if (tpl.cta_url_type === "portal_subscription") {
      button = { type: "URL", label: tpl.cta_label, url: `${portalBase}/`, sample: `${portalBase}/subscription/123` };
    } else {
      // portal_root (static — no variable)
      button = { type: "URL", label: tpl.cta_label, url: portalBase, sample: null };
    }
  }

  const approval_status = await getTemplateApprovalStatus(shop, tpl.provider_template_name, tpl.language);

  return json({
    baseId: base.id,
    name: tpl.provider_template_name,
    category: (tpl.category ?? "Utility").toUpperCase(),
    language: tpl.language,
    header: tpl.header ?? "",
    body: tpl.body,
    samples,
    button,
    approval_status,
  });
};

function approvalBadge(status: string | null) {
  if (status === "APPROVED") return <Badge tone="success">Approved</Badge>;
  if (status === "REJECTED") return <Badge tone="critical">Rejected</Badge>;
  if (status === "PENDING") return <Badge tone="attention">Pending</Badge>;
  return <Badge>Not submitted</Badge>;
}

/** A labelled value block with its own copy button — paste straight into Meta. */
function CopyField({
  label,
  value,
  multiline,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <BlockStack gap="100">
      <InlineStack align="space-between" blockAlign="center">
        <Text as="span" variant="headingSm">
          {label}
        </Text>
        <Button size="slim" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </InlineStack>
      <div
        style={{
          whiteSpace: "pre-wrap",
          fontFamily: "monospace",
          fontSize: 13,
          background: "#f6f6f7",
          border: "1px solid #e1e3e5",
          borderRadius: 8,
          padding: "10px 12px",
          wordBreak: multiline ? "break-word" : "normal",
        }}
      >
        {value}
      </div>
    </BlockStack>
  );
}

export default function WhatsAppTemplateCopy() {
  const data = useLoaderData<typeof loader>();
  const navigate = useNavigate();

  const sampleList = data.samples.map((s) => s.example).join(", ");

  return (
    <Page
      title={`Copy for Meta: ${data.name}`}
      titleMetadata={approvalBadge(data.approval_status)}
      backAction={{ onAction: () => navigate("/app/email-template") }}
      subtitle="Paste each field into Meta's template editor (or your BSP). Placeholders are left as {{1}}…{{n}}."
    >
      <Layout>
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <CopyField label="Name" value={data.name} />
              <InlineStack gap="400">
                <CopyField label="Category" value={data.category} />
                <CopyField label="Language" value={data.language} />
              </InlineStack>
              {data.header && <CopyField label="Header (text)" value={data.header} />}
              <CopyField label="Body" value={data.body} multiline />
            </BlockStack>
          </Card>
        </Layout.Section>

        <Layout.Section>
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Sample values
              </Text>
              <Text as="p" tone="subdued" variant="bodySm">
                Meta asks for one example per body variable, in order.
              </Text>
              <BlockStack gap="100">
                {data.samples.map((s) => (
                  <Text key={s.index} as="p" variant="bodySm">
                    <code>{`{{${s.index}}}`}</code> = {s.field} → <strong>{s.example || "—"}</strong>
                  </Text>
                ))}
              </BlockStack>
              {sampleList && <CopyField label="All samples (in order)" value={sampleList} />}
            </BlockStack>
          </Card>
        </Layout.Section>

        {data.button && (
          <Layout.Section>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Button — {data.button.type}
                </Text>
                <CopyField label="Button text" value={data.button.label} />
                <CopyField label="Button URL" value={data.button.url} />
                {data.button.sample ? (
                  <>
                    <Text as="p" tone="subdued" variant="bodySm">
                      Set URL type to <strong>Dynamic</strong>. Meta appends the <code>{`{{1}}`}</code>{" "}
                      to the Button URL automatically — don't add it yourself.
                    </Text>
                    <CopyField label="Sample URL (full)" value={data.button.sample} />
                  </>
                ) : (
                  <Text as="p" tone="subdued" variant="bodySm">
                    Static URL — no variable.
                  </Text>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        )}
      </Layout>
    </Page>
  );
}
