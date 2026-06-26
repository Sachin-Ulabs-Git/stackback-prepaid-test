import { json, type LoaderFunctionArgs, type ActionFunctionArgs, redirect } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Page,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Badge,
  Banner,
  Button,
  TextField,
  Select,
  Popover,
  DatePicker,
  Icon,
} from "@shopify/polaris";
import { DeleteIcon, PlusIcon, ArrowDownIcon, ArrowUpIcon, CalendarIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { bundleTable, shopLandingPagesTable } from "../../drizzle/schema";
import { and, eq, isNull, ne } from "drizzle-orm";
import {
  getLandingTemplate,
  getShopLandingPage,
  createShopLandingPage,
  updateShopLandingPage,
} from "../services/landing-pages.server";
import { mergeComponentSettings } from "../services/portal-templates.server";

// ────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────

const HANDLE_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validateHandle(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) return { ok: false, error: "Handle can't be empty." };
  if (value.length > 80) return { ok: false, error: "Handle must be 80 characters or fewer." };
  if (!HANDLE_REGEX.test(value)) {
    return { ok: false, error: "Handle may only contain lowercase letters, numbers, and single dashes." };
  }
  return { ok: true, value };
}

function stableStringify(v: any): string {
  return JSON.stringify(v, (_key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.keys(value)
        .sort()
        .reduce<Record<string, any>>((acc, k) => {
          acc[k] = value[k];
          return acc;
        }, {});
    }
    return value;
  });
}

interface FlashSaleWindow {
  label: string;
  date: string;
  window_start: number; // Unix ms
  window_end: number;   // Unix ms
  bundle_code: number;
}

function emptyWindow(): FlashSaleWindow {
  const now = Date.now();
  return {
    label: `Day ${1}`,
    date: "",
    window_start: now,
    window_end: now + 24 * 60 * 60 * 1000,
    bundle_code: 0,
  };
}

function validateWindows(windows: FlashSaleWindow[]): string | null {
  if (!Array.isArray(windows) || windows.length === 0) {
    return "A flash sale needs at least one window.";
  }
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (!w.bundle_code || Number(w.bundle_code) <= 0) {
      return `Window ${i + 1} is missing a bundle.`;
    }
    if (!w.window_start || !w.window_end) {
      return `Window ${i + 1} is missing start or end time.`;
    }
    if (Number(w.window_end) <= Number(w.window_start)) {
      return `Window ${i + 1} end time must be after start time.`;
    }
  }
  return null;
}

// ────────────────────────────────────────────────────────────────
// Loader
// ────────────────────────────────────────────────────────────────

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const templateId = parseInt(params.id ?? "");
  if (!templateId || Number.isNaN(templateId)) throw new Response("Not found", { status: 404 });

  const saleIdParam = params.saleId ?? "";
  if (!saleIdParam) throw new Response("Missing sale id", { status: 400 });

  const template = await getLandingTemplate(templateId);
  if (!template) throw new Response("Template not found", { status: 404 });
  if (template.type !== "flash_sale") {
    throw new Response("Wrong template type", { status: 400 });
  }

  // Fetch available flash-sale bundles for the per-window dropdown.
  const flashSaleBundles = await db
    .select({
      bundle_code: bundleTable.bundle_code,
      title: bundleTable.title,
      bundle_type: bundleTable.bundle_type,
    })
    .from(bundleTable)
    .where(
      and(
        eq(bundleTable.shop, session.shop),
        eq(bundleTable.active, true),
        eq(bundleTable.is_flash_sale_bundle, true),
        isNull(bundleTable.deletedAt),
      ),
    );

  const isNew = saleIdParam === "new";

  if (isNew) {
    const initialSettings = (template.default_settings ?? {}) as Record<string, any>;
    return json({
      template,
      page: null,
      initialSettings,
      initialHandle: "",
      initialIsActive: false,
      flashSaleBundles,
      saleId: "new" as const,
    });
  }

  const saleId = parseInt(saleIdParam);
  if (!saleId || Number.isNaN(saleId)) throw new Response("Invalid sale id", { status: 400 });

  const page = await getShopLandingPage(saleId);
  if (!page || page.shop !== session.shop || page.template_id !== templateId) {
    throw new Response("Flash sale not found", { status: 404 });
  }

  const initialSettings = mergeComponentSettings(
    template.default_settings || {},
    page.custom_settings || null,
  );

  return json({
    template,
    page,
    initialSettings,
    initialHandle: page.product_handle ?? "",
    initialIsActive: page.is_active,
    flashSaleBundles,
    saleId,
  });
}

// ────────────────────────────────────────────────────────────────
// Action
// ────────────────────────────────────────────────────────────────

export async function action({ request, params }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const templateId = parseInt(params.id ?? "");
  if (!templateId || Number.isNaN(templateId)) {
    return json({ success: false, error: "Bad template id" }, { status: 400 });
  }
  const saleIdParam = params.saleId ?? "";
  if (!saleIdParam) return json({ success: false, error: "Missing sale id" }, { status: 400 });

  const template = await getLandingTemplate(templateId);
  if (!template) return json({ success: false, error: "Template not found" }, { status: 404 });
  if (template.type !== "flash_sale") {
    return json({ success: false, error: "Wrong template type" }, { status: 400 });
  }

  const isNew = saleIdParam === "new";
  const saleId = isNew ? null : parseInt(saleIdParam);

  const form = await request.formData();
  const actionName = String(form.get("action") || "");

  // ── toggle_active ─────────────────────────────────
  if (actionName === "toggle_active") {
    if (!saleId) return json({ success: false, error: "Save the sale first" }, { status: 400 });
    const existing = await getShopLandingPage(saleId);
    if (!existing || existing.shop !== session.shop) {
      return json({ success: false, error: "Sale not found" }, { status: 404 });
    }
    await updateShopLandingPage(saleId, { is_active: !existing.is_active });
    return json({ success: true });
  }

  // ── save ──────────────────────────────────────────
  if (actionName !== "save") {
    return json({ success: false, error: "Unknown action" }, { status: 400 });
  }

  const settingsJson = String(form.get("settings") || "{}");
  let incoming: Record<string, any>;
  try {
    incoming = JSON.parse(settingsJson);
  } catch {
    return json({ success: false, error: "Invalid settings JSON" }, { status: 400 });
  }

  // Validate windows
  const windows = (incoming?.windows?.items ?? []) as FlashSaleWindow[];
  const winErr = validateWindows(windows);
  if (winErr) return json({ success: false, error: winErr }, { status: 400 });

  // Validate handle if provided
  const rawHandle = String(form.get("handle") || "").trim();
  let handleToWrite: string | undefined;
  if (rawHandle) {
    const v = validateHandle(rawHandle);
    if (!v.ok) return json({ success: false, error: v.error }, { status: 400 });

    // Shop-scoped uniqueness: no other landing page should share this handle.
    const clash = await db
      .select({ id: shopLandingPagesTable.id })
      .from(shopLandingPagesTable)
      .where(
        and(
          eq(shopLandingPagesTable.shop, session.shop),
          eq(shopLandingPagesTable.product_handle, v.value),
          ...(saleId ? [ne(shopLandingPagesTable.id, saleId)] : []),
        ),
      )
      .limit(1);
    if (clash.length > 0) {
      return json(
        { success: false, error: `Handle "${v.value}" is already used by another landing page.` },
        { status: 400 },
      );
    }
    handleToWrite = v.value;
  }

  const saleName = String(incoming?.hero?.name ?? "").trim() || "Untitled flash sale";

  try {
    if (isNew) {
      // Generate a unique slug for the new sale. Prefer handle, else timestamp-based.
      const baseSlug = handleToWrite ?? `flash-sale-${Date.now()}`;
      let slug = baseSlug;
      let attempt = 1;
      while (true) {
        const clash = await db
          .select({ id: shopLandingPagesTable.id })
          .from(shopLandingPagesTable)
          .where(and(eq(shopLandingPagesTable.shop, session.shop), eq(shopLandingPagesTable.slug, slug)))
          .limit(1);
        if (clash.length === 0) break;
        attempt += 1;
        slug = `${baseSlug}-${attempt}`;
      }

      const created = await createShopLandingPage(session.shop, {
        slug,
        title: saleName,
        template_id: templateId,
        custom_settings: incoming,
        is_active: false, // New sales start inactive; merchant activates after review.
      });
      if (handleToWrite) {
        await updateShopLandingPage(created.id, { product_handle: handleToWrite });
      }
      return redirect(`/app/landing-pages/customize/${templateId}/flash-sale/${created.id}`);
    }

    // Existing sale — update
    if (!saleId) return json({ success: false, error: "Bad sale id" }, { status: 400 });
    const existing = await getShopLandingPage(saleId);
    if (!existing || existing.shop !== session.shop || existing.template_id !== templateId) {
      return json({ success: false, error: "Sale not found" }, { status: 404 });
    }
    const merged = mergeComponentSettings(existing.custom_settings || {}, incoming);
    await updateShopLandingPage(saleId, {
      custom_settings: merged,
      title: saleName,
      ...(handleToWrite !== undefined ? { product_handle: handleToWrite } : {}),
    });
    return json({ success: true });
  } catch (e: any) {
    console.error("[flash-sale editor] save failed:", e);
    return json({ success: false, error: e?.message || String(e) }, { status: 500 });
  }
}

// ────────────────────────────────────────────────────────────────
// UI helpers
// ────────────────────────────────────────────────────────────────

function pad(n: number) { return String(n).padStart(2, "0"); }

function formatDateDisplay(ms: number): string {
  if (!ms) return "Pick a date";
  const d = new Date(ms);
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function formatTimeValue(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function combineDateTime(dateMs: number, timeStr: string): number {
  const [hh, mm] = (timeStr || "00:00").split(":").map(Number);
  const d = new Date(dateMs);
  d.setHours(hh || 0, mm || 0, 0, 0);
  return d.getTime();
}

// A compound Date + Time input. Stores a single Unix ms timestamp.
function DateTimeInput({
  label,
  valueMs,
  onChange,
  idKey,
}: {
  label: string;
  valueMs: number;
  onChange: (ms: number) => void;
  idKey: string;
}) {
  const [open, setOpen] = useState(false);
  const initialDate = useMemo(() => new Date(valueMs || Date.now()), [valueMs]);
  const [{ month, year }, setPickerMonth] = useState({
    month: initialDate.getMonth(),
    year: initialDate.getFullYear(),
  });

  return (
    <BlockStack gap="100">
      <Text as="p" variant="bodySm" tone="subdued">{label}</Text>
      <InlineStack gap="200">
        <div style={{ flex: 1 }}>
          <Popover
            active={open}
            activator={
              <Button icon={CalendarIcon} onClick={() => setOpen((v) => !v)} fullWidth disclosure>
                {formatDateDisplay(valueMs)}
              </Button>
            }
            onClose={() => setOpen(false)}
            preferredAlignment="left"
          >
            <div style={{ padding: 12 }}>
              <DatePicker
                month={month}
                year={year}
                onMonthChange={(m, y) => setPickerMonth({ month: m, year: y })}
                onChange={({ start }) => {
                  onChange(combineDateTime(start.getTime(), formatTimeValue(valueMs)));
                  setOpen(false);
                }}
                selected={new Date(valueMs)}
              />
            </div>
          </Popover>
        </div>
        <div style={{ width: 130 }}>
          <TextField
            label=""
            labelHidden
            type="time"
            value={formatTimeValue(valueMs)}
            onChange={(v) => onChange(combineDateTime(valueMs, v))}
            autoComplete="off"
          />
        </div>
      </InlineStack>
    </BlockStack>
  );
}

// ────────────────────────────────────────────────────────────────
// Page component
// ────────────────────────────────────────────────────────────────

export default function FlashSaleEditorPage() {
  const { template, page, initialSettings, initialHandle, initialIsActive, flashSaleBundles, saleId } =
    useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();

  const [settings, setSettings] = useState<any>(initialSettings);
  const [handle, setHandle] = useState<string>(initialHandle);

  const isNew = saleId === "new";
  const isLoading = fetcher.state !== "idle";

  const initialJson = useMemo(() => stableStringify(initialSettings), [initialSettings]);
  const currentJson = useMemo(() => stableStringify(settings), [settings]);
  const settingsChanged = currentJson !== initialJson;
  const handleChanged = handle.trim().toLowerCase() !== initialHandle;
  const hasChanges = settingsChanged || handleChanged;

  useEffect(() => {
    const sb = (globalThis as any).shopify?.saveBar;
    if (!sb) return;
    if (hasChanges) sb.show("flash-sale-save-bar");
    else sb.hide("flash-sale-save-bar");
  }, [hasChanges]);

  useEffect(() => {
    if (fetcher.data && "success" in fetcher.data && fetcher.data.success && fetcher.state === "idle") {
      const sb = (globalThis as any).shopify?.saveBar;
      sb?.hide("flash-sale-save-bar");
    }
  }, [fetcher.data, fetcher.state]);

  const windows: FlashSaleWindow[] = useMemo(
    () => (settings?.windows?.items ?? []) as FlashSaleWindow[],
    [settings],
  );

  const updateWindows = (next: FlashSaleWindow[]) => {
    setSettings((prev: any) => ({
      ...prev,
      windows: { ...(prev?.windows ?? {}), items: next },
    }));
  };

  const handleAddWindow = () => {
    const nextLabel = `Day ${windows.length + 1}`;
    const fresh = emptyWindow();
    fresh.label = nextLabel;
    updateWindows([...windows, fresh]);
  };

  const handleRemoveWindow = (index: number) => {
    updateWindows(windows.filter((_, i) => i !== index));
  };

  const handleMoveWindow = (index: number, delta: number) => {
    const next = [...windows];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    updateWindows(next);
  };

  const updateWindow = (index: number, patch: Partial<FlashSaleWindow>) => {
    const next = windows.map((w, i) => (i === index ? { ...w, ...patch } : w));
    updateWindows(next);
  };

  const handleSave = () => {
    const fd = new FormData();
    fd.append("action", "save");
    fd.append("settings", JSON.stringify(settings));
    if (handleChanged) fd.append("handle", handle.trim().toLowerCase());
    fetcher.submit(fd, { method: "post" });
  };

  const handleDiscard = () => {
    setSettings(JSON.parse(JSON.stringify(initialSettings)));
    setHandle(initialHandle);
  };

  const handleToggleActive = () => {
    const fd = new FormData();
    fd.append("action", "toggle_active");
    fetcher.submit(fd, { method: "post" });
  };

  const bundleOptions = useMemo(() => {
    const opts = (flashSaleBundles ?? []).map((b) => ({
      label: `${b.title} · ${b.bundle_type === "mix_and_match" ? "BYOB" : "Fixed"} (Code: ${b.bundle_code})`,
      value: String(b.bundle_code ?? ""),
    }));
    return [{ label: "— Pick a flash-sale bundle —", value: "" }, ...opts];
  }, [flashSaleBundles]);

  return (
    <Page
      title={settings?.hero?.name || "Flash sale"}
      subtitle={isNew ? "Create flash sale" : `Edit ${template.name}`}
      backAction={{ content: "Flash sales", url: `/app/landing-pages/customize/${template.id}` }}
      titleMetadata={
        !isNew ? (
          <Badge tone={initialIsActive ? "success" : undefined}>
            {initialIsActive ? "Active" : "Inactive"}
          </Badge>
        ) : undefined
      }
      secondaryActions={
        !isNew
          ? [
              {
                content: initialIsActive ? "Deactivate" : "Activate",
                onAction: handleToggleActive,
                loading: isLoading && fetcher.formData?.get("action") === "toggle_active",
              },
            ]
          : undefined
      }
    >
      <ui-save-bar id="flash-sale-save-bar">
        <button variant="primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? "Saving..." : "Save"}
        </button>
        <button onClick={handleDiscard} disabled={isLoading}>Discard</button>
      </ui-save-bar>

      <div aria-busy={isLoading} style={{ pointerEvents: isLoading ? "none" : "auto", opacity: isLoading ? 0.6 : 1, transition: "opacity 120ms" }}>
        <BlockStack gap="400">
          {fetcher.data && "success" in fetcher.data && !fetcher.data.success && (fetcher.data as any).error && (
            <Banner tone="critical" title="Save failed">
              <p>{(fetcher.data as any).error}</p>
            </Banner>
          )}

          {/* Hero */}
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">Sale details</Text>
              <TextField
                label="Sale name"
                value={settings?.hero?.name ?? ""}
                onChange={(v) =>
                  setSettings((prev: any) => ({ ...prev, hero: { ...(prev?.hero ?? {}), name: v } }))
                }
                autoComplete="off"
                helpText="Shown on the storefront header of the flash sale page."
              />
              <TextField
                label="Subheadline"
                value={settings?.hero?.subheadline ?? ""}
                onChange={(v) =>
                  setSettings((prev: any) => ({ ...prev, hero: { ...(prev?.hero ?? {}), subheadline: v } }))
                }
                autoComplete="off"
                multiline={2}
                helpText="Short line shown beneath the sale name."
              />
            </BlockStack>
          </Card>

          {/* Windows */}
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingMd">Windows</Text>
                <Button icon={PlusIcon} onClick={handleAddWindow}>Add window</Button>
              </InlineStack>

              {flashSaleBundles.length === 0 && (
                <Banner tone="warning" title="No flash-sale bundles available">
                  <p>
                    Go to the bundle editor, turn on the "Flash Sale Bundle" toggle on any bundles
                    you want to surface here, and save. Those bundles will then appear in the
                    per-window dropdown below.
                  </p>
                </Banner>
              )}

              {windows.length === 0 && (
                <Text as="p" tone="subdued">
                  No windows yet. Add at least one — each window maps a time range to a bundle.
                </Text>
              )}

              <BlockStack gap="400">
                {windows.map((w, i) => (
                  <Card key={i}>
                    <BlockStack gap="300">
                      <InlineStack align="space-between" blockAlign="center">
                        <Text as="h3" variant="headingSm">Window {i + 1}</Text>
                        <InlineStack gap="100">
                          <Button
                            icon={ArrowUpIcon}
                            onClick={() => handleMoveWindow(i, -1)}
                            disabled={i === 0}
                            accessibilityLabel="Move up"
                          />
                          <Button
                            icon={ArrowDownIcon}
                            onClick={() => handleMoveWindow(i, 1)}
                            disabled={i === windows.length - 1}
                            accessibilityLabel="Move down"
                          />
                          <Button
                            icon={DeleteIcon}
                            tone="critical"
                            onClick={() => handleRemoveWindow(i)}
                            accessibilityLabel="Remove window"
                          />
                        </InlineStack>
                      </InlineStack>

                      <InlineStack gap="300" wrap>
                        <div style={{ flex: 1, minWidth: 180 }}>
                          <TextField
                            label="Label"
                            value={w.label}
                            onChange={(v) => updateWindow(i, { label: v })}
                            autoComplete="off"
                            helpText="Tab label — e.g. “Day 1”"
                          />
                        </div>
                        <div style={{ flex: 1, minWidth: 180 }}>
                          <TextField
                            label="Date (display)"
                            value={w.date}
                            onChange={(v) => updateWindow(i, { date: v })}
                            autoComplete="off"
                            placeholder="Monday, July 15"
                            helpText="Shown on the locked-state card."
                          />
                        </div>
                      </InlineStack>

                      <InlineStack gap="300" wrap>
                        <div style={{ flex: 1, minWidth: 260 }}>
                          <DateTimeInput
                            label="Window start"
                            valueMs={w.window_start}
                            onChange={(ms) => updateWindow(i, { window_start: ms })}
                            idKey={`w-${i}-start`}
                          />
                        </div>
                        <div style={{ flex: 1, minWidth: 260 }}>
                          <DateTimeInput
                            label="Window end"
                            valueMs={w.window_end}
                            onChange={(ms) => updateWindow(i, { window_end: ms })}
                            idKey={`w-${i}-end`}
                          />
                        </div>
                      </InlineStack>

                      <Select
                        label="Bundle"
                        options={bundleOptions}
                        value={String(w.bundle_code ?? "")}
                        onChange={(v) => updateWindow(i, { bundle_code: Number(v) })}
                        helpText="Pick the flash-sale bundle that becomes live inside this window."
                      />
                    </BlockStack>
                  </Card>
                ))}
              </BlockStack>
            </BlockStack>
          </Card>

          {/* Landing page handle */}
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">Landing page</Text>
              <TextField
                label="Page handle"
                value={handle}
                onChange={(v) => setHandle(v)}
                autoComplete="off"
                prefix="/lp/flash-sale/"
                placeholder="holiday-blast"
                helpText="Lowercase letters, numbers, and single dashes. This becomes the URL segment."
              />
              {!isNew && (page as any)?.product_handle && (
                <Text as="p" tone="subdued" variant="bodySm">
                  Storefront URL (once active): /apps/stackback-portal/lp/flash-sale/
                  {(handle.trim() || (page as any).product_handle || (page as any).slug)}
                </Text>
              )}
              {!isNew && (
                <Text as="p" tone="subdued" variant="bodySm">
                  <b>Sale ID:</b> {saleId}
                </Text>
              )}
            </BlockStack>
          </Card>
        </BlockStack>
      </div>
    </Page>
  );
}
