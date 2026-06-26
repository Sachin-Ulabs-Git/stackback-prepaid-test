/**
 * Widgets Service (corrected model)
 *
 *   category (code) → widget TYPE (widget_templates, mapped to categories) → INSTANCE (shop_widgets)
 *   → activations (shop_widget_entities on products | plans | bundles).
 *
 * A category's theme block renders the instance(s) in that category whose ACTIVE entity covers the
 * open PDP. Explicit-only: nothing activated ⇒ nothing renders. Scope comes from the CATEGORY.
 * DB is the source of truth (no metaobject mirror).
 */

import { db } from "../db.server";
import {
  widgetTemplatesTable,
  shopWidgetsTable,
  shopWidgetEntitiesTable,
  subscribeTable,
  subscribeProductTable,
  bundleTable,
  bundleProductTable,
} from "../../drizzle/schema";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { mergeComponentSettings } from "./portal-templates.server";
import { getWidgetCandidateProducts, fetchStoreProducts } from "./portal-products.server";
import { getPlans } from "../models/Subscribe.server";
import {
  getWidgetCategory,
  MASTER_CATEGORY_KEY,
  type WidgetAppliesTo,
  type WidgetCategory,
} from "../constants/widget-categories";

// ==========================================
// TYPES
// ==========================================

export interface WidgetTemplate {
  id: number;
  template_key: string;
  name: string;
  description: string | null;
  preview_image: string | null;
  category: string | null;
  settings_schema: any;
  default_settings: any;
  is_system: boolean;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ShopWidget {
  id: number;
  shop: string;
  slug: string;
  template_id: number;
  category: string;
  title: string;
  custom_settings: any;
  position: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ShopWidgetEntity {
  id: number;
  shop: string;
  widget_id: number;
  entity_type: "product" | "plan" | "bundle";
  entity_ref: string;
  product_handle: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface EligibleEntity {
  entityType: "product" | "plan" | "bundle";
  entityRef: string;
  title: string;
  handle?: string;
  meta?: string;
  productCount?: number;
  activated: boolean;
}

export interface ResolvedWidget {
  widgetId: number;
  templateKey: string;
  category: string;
  settings: any; // { widget_settings: {...} }
  appliesTo: WidgetAppliesTo;
  activatedEntities: { subscribeCodes: number[]; bundleCodes: number[] };
}

// ==========================================
// TEMPLATE QUERIES (widget TYPE catalog)
// ==========================================

export async function getWidgetTemplates(): Promise<WidgetTemplate[]> {
  const rows = await db.select().from(widgetTemplatesTable).where(eq(widgetTemplatesTable.is_active, true));
  return rows as WidgetTemplate[];
}

export async function getWidgetTemplate(id: number): Promise<WidgetTemplate | null> {
  const rows = await db.select().from(widgetTemplatesTable).where(eq(widgetTemplatesTable.id, id)).limit(1);
  return (rows[0] as WidgetTemplate) ?? null;
}

export async function getWidgetTemplateByKey(key: string): Promise<WidgetTemplate | null> {
  const rows = await db.select().from(widgetTemplatesTable).where(eq(widgetTemplatesTable.template_key, key)).limit(1);
  return (rows[0] as WidgetTemplate) ?? null;
}

/** Seeded widgets belonging to a given category. */
export async function getWidgetTemplatesByCategory(categoryKey: string): Promise<WidgetTemplate[]> {
  const all = await getWidgetTemplates();
  return all.filter((t) => t.category === categoryKey);
}

// ==========================================
// INSTANCE CRUD
// ==========================================

export async function getShopWidget(id: number): Promise<ShopWidget | null> {
  const rows = await db.select().from(shopWidgetsTable).where(eq(shopWidgetsTable.id, id)).limit(1);
  return (rows[0] as ShopWidget) ?? null;
}

export async function listShopWidgets(shop: string): Promise<ShopWidget[]> {
  const rows = await db.select().from(shopWidgetsTable).where(eq(shopWidgetsTable.shop, shop));
  return rows as ShopWidget[];
}

export async function listShopWidgetsByCategory(shop: string, categoryKey: string): Promise<ShopWidget[]> {
  const rows = await db
    .select()
    .from(shopWidgetsTable)
    .where(and(eq(shopWidgetsTable.shop, shop), eq(shopWidgetsTable.category, categoryKey)))
    .orderBy(asc(shopWidgetsTable.position), desc(shopWidgetsTable.updated_at));
  return rows as ShopWidget[];
}

/**
 * The single per-shop config row for a seeded widget (1 per (shop, template)). Created lazily when
 * the merchant opens the widget's editor. slug = template_key; category mirrors the template.
 */
export async function getOrCreateShopWidgetForTemplate(shop: string, template: WidgetTemplate): Promise<ShopWidget> {
  const existing = await db
    .select()
    .from(shopWidgetsTable)
    .where(and(eq(shopWidgetsTable.shop, shop), eq(shopWidgetsTable.template_id, template.id)))
    .limit(1);
  if (existing.length > 0) return existing[0] as ShopWidget;

  const rows = await db
    .insert(shopWidgetsTable)
    .values({
      shop,
      slug: template.template_key,
      template_id: template.id,
      category: template.category || "master",
      title: template.name,
      custom_settings: null,
      position: 0,
      is_active: true,
    })
    .returning();
  return rows[0] as ShopWidget;
}

export type UpdateShopWidgetInput = Partial<Pick<ShopWidget, "title" | "custom_settings" | "position" | "is_active">>;

export async function updateShopWidget(id: number, updates: UpdateShopWidgetInput): Promise<ShopWidget | null> {
  const rows = await db
    .update(shopWidgetsTable)
    .set({ ...updates, updated_at: new Date() })
    .where(eq(shopWidgetsTable.id, id))
    .returning();
  return (rows[0] as ShopWidget) ?? null;
}

export async function deleteShopWidget(id: number): Promise<boolean> {
  const rows = await db.delete(shopWidgetsTable).where(eq(shopWidgetsTable.id, id)).returning({ id: shopWidgetsTable.id });
  return rows.length > 0;
}

// ==========================================
// ENTITY ACTIVATION
// ==========================================

export async function listWidgetEntities(shop: string, widgetId: number): Promise<ShopWidgetEntity[]> {
  const rows = await db
    .select()
    .from(shopWidgetEntitiesTable)
    .where(and(eq(shopWidgetEntitiesTable.shop, shop), eq(shopWidgetEntitiesTable.widget_id, widgetId)));
  return rows as ShopWidgetEntity[];
}

export async function setEntityActive(
  shop: string,
  widgetId: number,
  entityType: "product" | "plan" | "bundle",
  entityRef: string,
  productHandle: string | null,
  active: boolean,
): Promise<void> {
  await db
    .insert(shopWidgetEntitiesTable)
    .values({ shop, widget_id: widgetId, entity_type: entityType, entity_ref: entityRef, product_handle: productHandle, is_active: active })
    .onConflictDoUpdate({
      target: [shopWidgetEntitiesTable.widget_id, shopWidgetEntitiesTable.entity_type, shopWidgetEntitiesTable.entity_ref],
      set: { is_active: active, product_handle: productHandle, updated_at: new Date() },
    });
}

// ==========================================
// ELIGIBILITY (admin picker, per instance)
// ==========================================

function isOneTimeOnly(c: WidgetCategory): boolean {
  const a = c.applies_to;
  return !!a.onetime && !a.subscriptions && Array.isArray(a.bundle_types) && a.bundle_types.length === 0;
}

export interface WidgetEligibility {
  widget: ShopWidget;
  category: WidgetCategory;
  entities: EligibleEntity[];
}

export async function getWidgetEligibility(admin: any, shop: string, widgetId: number): Promise<WidgetEligibility | null> {
  const widget = await getShopWidget(widgetId);
  if (!widget) return null;
  const category = getWidgetCategory(widget.category);
  if (!category) return null;

  const active = await listWidgetEntities(shop, widgetId);
  const activeKey = new Set(active.filter((e) => e.is_active).map((e) => `${e.entity_type}:${e.entity_ref}`));

  const entities: EligibleEntity[] = [];

  if (category.entity === "product") {
    const products = isOneTimeOnly(category)
      ? await fetchStoreProducts(admin, shop)
      : await getWidgetCandidateProducts(admin, shop, category.applies_to);
    const seen = new Set<string>();
    for (const p of products as any[]) {
      const pid = p.productId;
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      entities.push({ entityType: "product", entityRef: pid, title: p.title, handle: p.handle, activated: activeKey.has(`product:${pid}`) });
    }
  } else if (category.entity === "plan") {
    const plans = await getPlans(shop);
    for (const plan of plans as any[]) {
      if (!plan.active || plan.deletedAt || !plan.subscribe_code) continue;
      const ref = String(plan.subscribe_code);
      entities.push({
        entityType: "plan",
        entityRef: ref,
        title: plan.title || `Plan ${plan.subscribe_code}`,
        productCount: Array.isArray(plan.products) ? plan.products.length : 0,
        activated: activeKey.has(`plan:${ref}`),
      });
    }
  } else if (category.entity === "bundle") {
    const conds = [
      eq(bundleTable.shop, shop),
      eq(bundleTable.active, true),
      eq(bundleTable.show_on_pdp, true),
      eq(bundleTable.is_flash_sale_bundle, false),
      isNull(bundleTable.deletedAt),
    ];
    if (category.bundle_type_filter) conds.push(inArray(bundleTable.bundle_type, category.bundle_type_filter));
    const bundles = await db
      .select({ bundle_code: bundleTable.bundle_code, title: bundleTable.title, bundle_type: bundleTable.bundle_type })
      .from(bundleTable)
      .where(and(...conds));
    for (const b of bundles) {
      if (!b.bundle_code) continue;
      const ref = String(b.bundle_code);
      entities.push({ entityType: "bundle", entityRef: ref, title: b.title, meta: b.bundle_type, activated: activeKey.has(`bundle:${ref}`) });
    }
  }

  return { widget, category, entities };
}

// ==========================================
// STOREFRONT RESOLUTION (explicit-only, first-match by position)
// ==========================================

export async function getResolvedWidgetsForHandleAndCategory(
  shop: string,
  handle: string,
  categoryKey: string,
): Promise<ResolvedWidget[]> {
  const category = getWidgetCategory(categoryKey) || getWidgetCategory(MASTER_CATEGORY_KEY)!;
  const catKey = category.key;

  const widgets = (await db
    .select()
    .from(shopWidgetsTable)
    .where(and(eq(shopWidgetsTable.shop, shop), eq(shopWidgetsTable.category, catKey), eq(shopWidgetsTable.is_active, true)))
    .orderBy(asc(shopWidgetsTable.position))) as ShopWidget[];
  if (widgets.length === 0) return [];

  const widgetIds = widgets.map((w) => w.id);
  const ents = (await db
    .select()
    .from(shopWidgetEntitiesTable)
    .where(
      and(
        eq(shopWidgetEntitiesTable.shop, shop),
        inArray(shopWidgetEntitiesTable.widget_id, widgetIds),
        eq(shopWidgetEntitiesTable.is_active, true),
      ),
    )) as ShopWidgetEntity[];
  if (ents.length === 0) return [];

  // Batch: which plan/bundle codes cover THIS product handle.
  const planRefs = [...new Set(ents.filter((e) => e.entity_type === "plan").map((e) => Number(e.entity_ref)).filter(Boolean))];
  const bundleRefs = [...new Set(ents.filter((e) => e.entity_type === "bundle").map((e) => Number(e.entity_ref)).filter(Boolean))];

  const coveringPlans = new Set<number>();
  if (planRefs.length > 0) {
    const rows = await db
      .select({ code: subscribeTable.subscribe_code })
      .from(subscribeProductTable)
      .innerJoin(subscribeTable, eq(subscribeProductTable.subscribeId, subscribeTable.id))
      .where(
        and(
          eq(subscribeProductTable.shop, shop),
          eq(subscribeProductTable.productHandle, handle),
          inArray(subscribeTable.subscribe_code, planRefs),
        ),
      );
    for (const r of rows) if (r.code) coveringPlans.add(r.code);
  }

  const coveringBundles = new Set<number>();
  if (bundleRefs.length > 0) {
    const rows = await db
      .select({ code: bundleTable.bundle_code })
      .from(bundleProductTable)
      .innerJoin(bundleTable, eq(bundleProductTable.bundleId, bundleTable.id))
      .where(
        and(
          eq(bundleProductTable.shop, shop),
          eq(bundleProductTable.productHandle, handle),
          inArray(bundleTable.bundle_code, bundleRefs),
        ),
      );
    for (const r of rows) if (r.code) coveringBundles.add(r.code);
  }

  // First covering instance by position wins.
  for (const widget of widgets) {
    const mine = ents.filter((e) => e.widget_id === widget.id);
    const subscribeCodes: number[] = [];
    const bundleCodes: number[] = [];
    let productCovered = false;
    for (const e of mine) {
      if (e.entity_type === "product") {
        if (e.product_handle === handle) productCovered = true;
      } else if (e.entity_type === "plan") {
        const c = Number(e.entity_ref);
        if (coveringPlans.has(c)) subscribeCodes.push(c);
      } else if (e.entity_type === "bundle") {
        const c = Number(e.entity_ref);
        if (coveringBundles.has(c)) bundleCodes.push(c);
      }
    }
    if (!productCovered && subscribeCodes.length === 0 && bundleCodes.length === 0) continue;

    const template = await getWidgetTemplate(widget.template_id);
    if (!template) continue;
    return [
      {
        widgetId: widget.id,
        templateKey: template.template_key,
        category: catKey,
        settings: mergeComponentSettings(template.default_settings || {}, widget.custom_settings || null),
        appliesTo: category.applies_to,
        activatedEntities: { subscribeCodes, bundleCodes },
      },
    ];
  }
  return [];
}
