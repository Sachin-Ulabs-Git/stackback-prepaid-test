import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { useEffect, useMemo, useState } from "react";
import {
  Page, Card, BlockStack, InlineStack, Text, Badge, Banner, Button, TextField, Select, Checkbox, Divider, IndexTable,
} from "@shopify/polaris";
import { authenticate, unauthenticated } from "../shopify.server";
import {
  getWidgetTemplateByKey, getOrCreateShopWidgetForTemplate, getWidgetEligibility, updateShopWidget, setEntityActive,
} from "../services/widgets.server";
import { mergeComponentSettings } from "../services/portal-templates.server";
import { getWidgetCategory } from "../constants/widget-categories";

function stableStringify(v: any): string {
  return JSON.stringify(v, (_k, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.keys(value).sort().reduce<Record<string, any>>((a, k) => { a[k] = value[k]; return a; }, {});
    }
    return value;
  });
}
function setDeep(obj: any, path: string[], value: any): any {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  return { ...(obj ?? {}), [head]: setDeep(obj?.[head], rest, value) };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const template = await getWidgetTemplateByKey(params.templateKey ?? "");
  if (!template) throw new Response("Widget not found", { status: 404 });

  const widget = await getOrCreateShopWidgetForTemplate(session.shop, template);
  const { admin } = await unauthenticated.admin(session.shop);
  const eligibility = await getWidgetEligibility(admin, session.shop, widget.id);

  const category = getWidgetCategory(template.category || "master");
  const initialSettings = mergeComponentSettings(template.default_settings || {}, widget.custom_settings || null);

  return json({
    templateKey: template.template_key,
    widget: { id: widget.id, title: widget.title, is_active: widget.is_active },
    categoryLabel: category?.label ?? (template.category || "master"),
    entityType: category?.entity ?? "product",
    settingsSchema: template.settings_schema,
    initialSettings,
    entities: eligibility?.entities ?? [],
  });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const template = await getWidgetTemplateByKey(params.templateKey ?? "");
  if (!template) return json({ success: false, error: "Widget not found" }, { status: 404 });

  const widget = await getOrCreateShopWidgetForTemplate(session.shop, template);
  const form = await request.formData();
  const actionName = String(form.get("action") || "");

  try {
    if (actionName === "save") {
      const title = String(form.get("title") || widget.title);
      let incoming: Record<string, any> = {};
      try { incoming = JSON.parse(String(form.get("settings") || "{}")); } catch { return json({ success: false, error: "Invalid settings JSON" }, { status: 400 }); }
      const merged = mergeComponentSettings(widget.custom_settings || {}, incoming);
      await updateShopWidget(widget.id, { title, custom_settings: merged });
      return json({ success: true });
    }
    if (actionName === "toggle_active") {
      await updateShopWidget(widget.id, { is_active: !widget.is_active });
      return json({ success: true });
    }
    if (actionName === "toggle_entity") {
      const entityType = String(form.get("entityType") || "") as "product" | "plan" | "bundle";
      const entityRef = String(form.get("entityRef") || "");
      const productHandle = form.get("productHandle") ? String(form.get("productHandle")) : null;
      const active = String(form.get("active") || "") === "true";
      await setEntityActive(session.shop, widget.id, entityType, entityRef, productHandle, active);
      return json({ success: true });
    }
    return json({ success: false, error: "Unknown action" }, { status: 400 });
  } catch (e: any) {
    console.error(`[widget editor ${actionName}] failed:`, e);
    return json({ success: false, error: e?.message || String(e) }, { status: 500 });
  }
}

function SchemaField({ schemaKey, schema, value, path, onChange }: {
  schemaKey: string; schema: any; value: any; path: string[]; onChange: (path: string[], value: any) => void;
}) {
  const fieldKey = path.join(".");
  if (schema.type === "object" && schema.properties) {
    const nested = value || {};
    return (
      <Card key={fieldKey}>
        <BlockStack gap="300">
          <Text as="h3" variant="headingSm" fontWeight="semibold">{schema.title || schemaKey}</Text>
          {schema.description && <Text as="p" tone="subdued" variant="bodySm">{schema.description}</Text>}
          <Divider />
          {Object.entries(schema.properties).map(([nk, ns]: [string, any]) => (
            <SchemaField key={nk} schemaKey={nk} schema={ns} value={nested?.[nk] ?? ns.default} path={[...path, nk]} onChange={onChange} />
          ))}
        </BlockStack>
      </Card>
    );
  }
  if (schema.format === "color") {
    return (
      <InlineStack key={fieldKey} gap="200" blockAlign="center">
        <div style={{ width: 220 }}>
          <Text as="span" fontWeight="medium">{schema.title || schemaKey}</Text>
          {schema.description && <Text as="p" tone="subdued" variant="bodySm">{schema.description}</Text>}
        </div>
        <input type="color" value={value || "#000000"} onChange={(e) => onChange(path, e.target.value)}
          style={{ width: 48, height: 32, border: "1px solid #ddd", borderRadius: 4, cursor: "pointer" }} />
        <Text as="span" tone="subdued" variant="bodySm">{value || "#000000"}</Text>
      </InlineStack>
    );
  }
  if (schema.enum) {
    return <Select key={fieldKey} label={schema.title || schemaKey} options={schema.enum.map((o: string) => ({ label: o, value: o }))} value={value ?? schema.default} onChange={(v) => onChange(path, v)} helpText={schema.description} />;
  }
  if (schema.type === "integer") {
    return <TextField key={fieldKey} label={schema.title || schemaKey} type="number" value={String(value ?? schema.default ?? 0)} onChange={(v) => onChange(path, Number(v))} autoComplete="off" helpText={schema.description} />;
  }
  if (schema.type === "boolean") {
    return <Checkbox key={fieldKey} label={schema.title || schemaKey} checked={value ?? schema.default ?? false} onChange={(v) => onChange(path, v)} helpText={schema.description} />;
  }
  return <TextField key={fieldKey} label={schema.title || schemaKey} value={String(value ?? schema.default ?? "")} onChange={(v) => onChange(path, v)} autoComplete="off" helpText={schema.description} />;
}

export default function WidgetEditorPage() {
  const { widget, categoryLabel, entityType, settingsSchema, initialSettings, entities } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();

  const [title, setTitle] = useState(widget.title);
  const [settings, setSettings] = useState<any>(initialSettings);

  const initialJson = useMemo(() => stableStringify({ title: widget.title, settings: initialSettings }), [widget.title, initialSettings]);
  const currentJson = useMemo(() => stableStringify({ title, settings }), [title, settings]);
  const hasChanges = currentJson !== initialJson;
  const isLoading = fetcher.state !== "idle";

  useEffect(() => {
    const sb = (globalThis as any).shopify?.saveBar;
    if (!sb) return;
    if (hasChanges) sb.show("widget-save-bar"); else sb.hide("widget-save-bar");
  }, [hasChanges]);
  useEffect(() => {
    if (fetcher.data?.success && fetcher.state === "idle") (globalThis as any).shopify?.saveBar?.hide("widget-save-bar");
  }, [fetcher.data?.success, fetcher.state]);

  const handleChange = (path: string[], value: any) => setSettings((p: any) => setDeep(p, path, value));
  const handleSave = () => {
    const fd = new FormData();
    fd.append("action", "save");
    fd.append("title", title);
    fd.append("settings", JSON.stringify(settings));
    fetcher.submit(fd, { method: "post" });
  };
  const handleDiscard = () => { setTitle(widget.title); setSettings(JSON.parse(JSON.stringify(initialSettings))); };
  const submit = (extra: Record<string, string>) => {
    const fd = new FormData();
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    fetcher.submit(fd, { method: "post" });
  };
  const toggleEntity = (e: any) => submit({
    action: "toggle_entity", entityType: e.entityType, entityRef: e.entityRef,
    ...(e.handle ? { productHandle: e.handle } : {}), active: String(!e.activated),
  });

  const entityNoun = entityType === "plan" ? "plans" : entityType === "bundle" ? "bundles" : "products";
  const schemaProps = settingsSchema?.properties ?? {};

  return (
    <Page
      title={title}
      subtitle={`${categoryLabel} widget`}
      backAction={{ content: "Widgets", url: "/app/widgets" }}
      titleMetadata={<Badge tone={widget.is_active ? "success" : undefined}>{widget.is_active ? "Active" : "Inactive"}</Badge>}
      secondaryActions={[
        { content: widget.is_active ? "Deactivate" : "Activate", onAction: () => submit({ action: "toggle_active" }), loading: isLoading && fetcher.formData?.get("action") === "toggle_active" },
      ]}
    >
      <ui-save-bar id="widget-save-bar">
        <button variant="primary" onClick={handleSave} disabled={isLoading}>{isLoading ? "Saving..." : "Save"}</button>
        <button onClick={handleDiscard} disabled={isLoading}>Discard</button>
      </ui-save-bar>

      <BlockStack gap="400">
        {fetcher.data && "success" in fetcher.data && !fetcher.data.success && (fetcher.data as any).error && (
          <Banner tone="critical" title="Action failed"><p>{(fetcher.data as any).error}</p></Banner>
        )}

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">Widget</Text>
            <TextField label="Name" value={title} onChange={setTitle} autoComplete="off" />
          </BlockStack>
        </Card>

        <Card padding="0">
          <div style={{ padding: "12px 16px" }}>
            <Text as="h2" variant="headingMd">Eligible {entityNoun}</Text>
            <Text as="p" tone="subdued">Activate the {entityNoun} that should show this widget on their product pages.</Text>
          </div>
          {entities.length === 0 ? (
            <div style={{ padding: 24 }}><Text as="p" tone="subdued">No eligible {entityNoun} found.</Text></div>
          ) : (
            <IndexTable resourceName={{ singular: "entry", plural: "entries" }} itemCount={entities.length} selectable={false}
              headings={[{ title: "Name" }, { title: "Details" }, { title: "Status" }, { title: "" }]}>
              {entities.map((e: any, index: number) => (
                <IndexTable.Row id={`${e.entityType}:${e.entityRef}`} key={`${e.entityType}:${e.entityRef}`} position={index}>
                  <IndexTable.Cell><Text as="span" fontWeight="medium">{e.title}</Text></IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone="subdued">
                      {e.handle ? e.handle : e.meta ? e.meta : ""}
                      {typeof e.productCount === "number" ? `${e.handle || e.meta ? " · " : ""}${e.productCount} product${e.productCount === 1 ? "" : "s"}` : ""}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{e.activated ? <Badge tone="success">Activated</Badge> : <Badge>Not activated</Badge>}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button size="slim" onClick={() => toggleEntity(e)} disabled={isLoading}>{e.activated ? "Deactivate" : "Activate"}</Button>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>

        <Text as="h2" variant="headingMd">Appearance</Text>
        {Object.entries(schemaProps).map(([k, s]: [string, any]) => (
          <SchemaField key={k} schemaKey={k} schema={s} value={settings?.[k]} path={[k]} onChange={handleChange} />
        ))}

        <Card>
          <BlockStack gap="200">
            <Text as="h2" variant="headingMd">Where this shows</Text>
            <Text as="p" tone="subdued">
              Add the “{categoryLabel}” theme block to your product template. It renders only on the
              product pages of the {entityNoun} activated above.
            </Text>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
