import { json, redirect, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate, useSubmit, Outlet, useLocation } from "@remix-run/react";
import { Page, Layout, Card, FormLayout, TextField, Button, BlockStack, Text, Banner } from "@shopify/polaris";
import { useState } from "react";
import { authenticate } from "../shopify.server";
import {
  getTemplateById,
  getActiveEmailTemplate,
  saveShopCustomization,
  resetToGlobalTemplate,
} from "../services/email-templates.server";
import { DEFAULT_TEMPLATE_VARIABLES } from "../constants/email-templates-v2";

const formatType = (type: string) =>
  type.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const base = await getTemplateById(parseInt(params.id!));
  if (!base) throw new Response("Template not found", { status: 404 });

  // Prefill from the EFFECTIVE template (shop override > global).
  const effective = (await getActiveEmailTemplate(base.template_type, shop)) ?? base;

  return json({
    baseId: base.id,
    template_type: base.template_type,
    name: effective.name,
    subject: effective.subject,
    html_content: effective.html_content,
    text_content: effective.text_content,
    isCustomized: !!effective.shop,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const fd = await request.formData();
  const templateType = String(fd.get("template_type"));

  if (fd.get("action") === "reset") {
    await resetToGlobalTemplate(shop, templateType);
    return redirect("/app/email-template");
  }

  // Edit-in-place: write a transparent per-shop override (global untouched).
  await saveShopCustomization(shop, templateType, {
    name: String(fd.get("name") ?? ""),
    subject: String(fd.get("subject") ?? ""),
    html_content: String(fd.get("html_content") ?? ""),
    text_content: String(fd.get("text_content") ?? ""),
  });
  return redirect("/app/email-template");
};

export default function EmailTemplateEditor() {
  const data = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const submit = useSubmit();
  const location = useLocation();

  const [name, setName] = useState(data.name ?? "");
  const [subject, setSubject] = useState(data.subject ?? "");
  const [htmlContent, setHtmlContent] = useState(data.html_content ?? "");
  const [textContent, setTextContent] = useState(data.text_content ?? "");

  // Preview/test are nested routes; render the outlet when on one (after hooks).
  const isNested = location.pathname.includes("/preview") || location.pathname.includes("/test");
  if (isNested) return <Outlet />;

  const handleSave = () => {
    const fd = new FormData();
    fd.append("action", "save");
    fd.append("template_type", data.template_type);
    fd.append("name", name);
    fd.append("subject", subject);
    fd.append("html_content", htmlContent);
    fd.append("text_content", textContent);
    submit(fd, { method: "post" });
  };

  const handleReset = () => {
    if (confirm("Reset this template to the default? Your changes will be lost.")) {
      const fd = new FormData();
      fd.append("action", "reset");
      fd.append("template_type", data.template_type);
      submit(fd, { method: "post" });
    }
  };

  const vars = DEFAULT_TEMPLATE_VARIABLES[data.template_type as keyof typeof DEFAULT_TEMPLATE_VARIABLES] || {};

  return (
    <Page
      title={`Edit: ${formatType(data.template_type)}`}
      backAction={{ onAction: () => navigate("/app/email-template") }}
      primaryAction={{ content: "Save", onAction: handleSave }}
      secondaryActions={
        data.isCustomized
          ? [{ content: "Reset to default", destructive: true, onAction: handleReset }]
          : []
      }
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Banner>
              <Text as="p">
                Use variables like <code>{"{{customer_first_name}}"}</code>,{" "}
                <code>{"{{amount_due}}"}</code>. See the sidebar for this template's variables.
              </Text>
            </Banner>
            {data.isCustomized && (
              <Banner tone="info">
                <Text as="p">
                  This template is customized for your store. Reset to return to the default.
                </Text>
              </Banner>
            )}

            <Card>
              <FormLayout>
                <TextField label="Template Name" value={name} onChange={setName} autoComplete="off" />
                <TextField label="Template Type" value={formatType(data.template_type)} disabled autoComplete="off" />
                <TextField
                  label="Subject Line"
                  value={subject}
                  onChange={setSubject}
                  autoComplete="off"
                  helpText="Use variables to personalize the subject"
                />
                <TextField
                  label="HTML Content"
                  value={htmlContent}
                  onChange={setHtmlContent}
                  multiline={12}
                  autoComplete="off"
                  helpText="Full HTML email content"
                />
                <TextField
                  label="Plain Text Content"
                  value={textContent}
                  onChange={setTextContent}
                  multiline={8}
                  autoComplete="off"
                  helpText="Plain text fallback for clients that don't support HTML"
                />
              </FormLayout>
            </Card>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Available Variables
                </Text>
                <BlockStack gap="100">
                  {Object.keys(vars).map((k) => (
                    <Text key={k} as="p" variant="bodySm">
                      <code>{"{{" + k + "}}"}</code>
                    </Text>
                  ))}
                </BlockStack>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="200">
                <Button fullWidth onClick={() => navigate(`/app/email-template/${data.baseId}/preview`)}>
                  Preview Template
                </Button>
                <Button fullWidth onClick={() => navigate(`/app/email-template/${data.baseId}/test`)}>
                  Send Test Email
                </Button>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
