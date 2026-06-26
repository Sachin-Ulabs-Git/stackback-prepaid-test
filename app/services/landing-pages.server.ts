import { db } from "../db.server";
import { landingTemplatesTable, shopLandingPagesTable } from "../../drizzle/schema";
import { and, desc, eq } from "drizzle-orm";
import { mergeComponentSettings } from "./portal-templates.server";

// ==========================================
// TYPES
// ==========================================

export interface LandingTemplate {
  id: number;
  template_key: string;
  type: string | null;
  name: string;
  description: string | null;
  preview_image: string | null;
  is_system: boolean;
  is_active: boolean;
  settings_schema: any;
  default_settings: any;
  created_at: Date;
  updated_at: Date;
}

export interface ShopLandingPage {
  id: number;
  shop: string;
  slug: string;
  template_id: number;
  title: string;
  product_gid: string | null;
  product_handle: string | null;
  custom_settings: any;
  custom_css: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface CompiledLandingPageConfig {
  template: LandingTemplate;
  page: ShopLandingPage;
  settings: any;
  customCSS: string | null;
  isActive: boolean;
}

// ==========================================
// TEMPLATE QUERIES
// ==========================================

export async function getLandingTemplates(): Promise<LandingTemplate[]> {
  const rows = await db
    .select()
    .from(landingTemplatesTable)
    .where(eq(landingTemplatesTable.is_active, true));
  return rows as LandingTemplate[];
}

export async function getLandingTemplate(id: number): Promise<LandingTemplate | null> {
  const rows = await db
    .select()
    .from(landingTemplatesTable)
    .where(eq(landingTemplatesTable.id, id))
    .limit(1);
  return (rows[0] as LandingTemplate) ?? null;
}

export async function getLandingTemplateByKey(key: string): Promise<LandingTemplate | null> {
  const rows = await db
    .select()
    .from(landingTemplatesTable)
    .where(eq(landingTemplatesTable.template_key, key))
    .limit(1);
  return (rows[0] as LandingTemplate) ?? null;
}

// ==========================================
// SHOP LANDING PAGE CRUD
// ==========================================

export async function listShopLandingPages(shop: string): Promise<ShopLandingPage[]> {
  const rows = await db
    .select()
    .from(shopLandingPagesTable)
    .where(eq(shopLandingPagesTable.shop, shop))
    .orderBy(desc(shopLandingPagesTable.updated_at));
  return rows as ShopLandingPage[];
}

export async function getShopLandingPage(id: number): Promise<ShopLandingPage | null> {
  const rows = await db
    .select()
    .from(shopLandingPagesTable)
    .where(eq(shopLandingPagesTable.id, id))
    .limit(1);
  return (rows[0] as ShopLandingPage) ?? null;
}

export async function getShopLandingPageBySlug(
  shop: string,
  slug: string,
): Promise<ShopLandingPage | null> {
  const rows = await db
    .select()
    .from(shopLandingPagesTable)
    .where(
      and(eq(shopLandingPagesTable.shop, shop), eq(shopLandingPagesTable.slug, slug)),
    )
    .limit(1);
  return (rows[0] as ShopLandingPage) ?? null;
}

export async function getShopLandingPageByTemplateAndHandle(
  shop: string,
  templateKey: string,
  productHandle: string,
): Promise<ShopLandingPage | null> {
  const rows = await db
    .select({
      id: shopLandingPagesTable.id,
      shop: shopLandingPagesTable.shop,
      slug: shopLandingPagesTable.slug,
      template_id: shopLandingPagesTable.template_id,
      title: shopLandingPagesTable.title,
      product_gid: shopLandingPagesTable.product_gid,
      product_handle: shopLandingPagesTable.product_handle,
      custom_settings: shopLandingPagesTable.custom_settings,
      custom_css: shopLandingPagesTable.custom_css,
      is_active: shopLandingPagesTable.is_active,
      created_at: shopLandingPagesTable.created_at,
      updated_at: shopLandingPagesTable.updated_at,
    })
    .from(shopLandingPagesTable)
    .innerJoin(
      landingTemplatesTable,
      eq(shopLandingPagesTable.template_id, landingTemplatesTable.id),
    )
    .where(
      and(
        eq(shopLandingPagesTable.shop, shop),
        eq(landingTemplatesTable.template_key, templateKey),
        eq(shopLandingPagesTable.product_handle, productHandle),
      ),
    )
    .limit(1);
  return (rows[0] as ShopLandingPage) ?? null;
}

export async function getCompiledLandingPageByTemplateAndHandle(
  shop: string,
  templateKey: string,
  productHandle: string,
): Promise<CompiledLandingPageConfig | null> {
  const page = await getShopLandingPageByTemplateAndHandle(shop, templateKey, productHandle);
  if (!page) return null;

  const template = await getLandingTemplate(page.template_id);
  if (!template) return null;

  const settings = mergeComponentSettings(
    template.default_settings || {},
    page.custom_settings || null,
  );

  return {
    template,
    page,
    settings,
    customCSS: page.custom_css,
    isActive: page.is_active,
  };
}

export interface CreateShopLandingPageInput {
  slug: string;
  title: string;
  template_id: number;
  product_gid?: string | null;
  custom_settings?: any;
  custom_css?: string | null;
  is_active?: boolean;
}

export async function createShopLandingPage(
  shop: string,
  input: CreateShopLandingPageInput,
): Promise<ShopLandingPage> {
  const rows = await db
    .insert(shopLandingPagesTable)
    .values({
      shop,
      slug: input.slug,
      title: input.title,
      template_id: input.template_id,
      product_gid: input.product_gid ?? null,
      custom_settings: input.custom_settings ?? null,
      custom_css: input.custom_css ?? null,
      is_active: input.is_active ?? true,
    })
    .returning();
  return rows[0] as ShopLandingPage;
}

export type UpdateShopLandingPageInput = Partial<
  Pick<
    ShopLandingPage,
    | "slug"
    | "title"
    | "template_id"
    | "product_gid"
    | "product_handle"
    | "custom_settings"
    | "custom_css"
    | "is_active"
  >
>;

export async function updateShopLandingPage(
  id: number,
  updates: UpdateShopLandingPageInput,
): Promise<ShopLandingPage | null> {
  const rows = await db
    .update(shopLandingPagesTable)
    .set({ ...updates, updated_at: new Date() })
    .where(eq(shopLandingPagesTable.id, id))
    .returning();
  return (rows[0] as ShopLandingPage) ?? null;
}

export async function deleteShopLandingPage(id: number): Promise<boolean> {
  const rows = await db
    .delete(shopLandingPagesTable)
    .where(eq(shopLandingPagesTable.id, id))
    .returning({ id: shopLandingPagesTable.id });
  return rows.length > 0;
}

// ==========================================
// PER-TEMPLATE / PER-PRODUCT CUSTOMIZE HELPER
// ==========================================

/**
 * Find or create the shop_landing_pages row that backs the customize editor
 * for a given (shop, template, product). Matches on (shop, template_id,
 * product_gid); on miss, inserts a new row with slug `${template_key}-${productId}`
 * (suffixed -2, -3... on collision). New rows default to is_active: false.
 */
export async function getOrCreateShopLandingPageForTemplateProduct(
  shop: string,
  template_id: number,
  product_gid: string,
  productHandle?: string,
): Promise<ShopLandingPage> {
  const existing = await db
    .select()
    .from(shopLandingPagesTable)
    .where(
      and(
        eq(shopLandingPagesTable.shop, shop),
        eq(shopLandingPagesTable.template_id, template_id),
        eq(shopLandingPagesTable.product_gid, product_gid),
      ),
    )
    .limit(1);

  if (existing.length > 0) return existing[0] as ShopLandingPage;

  const template = await getLandingTemplate(template_id);
  if (!template) throw new Error(`Template ${template_id} not found`);

  const productIdNumeric = product_gid.replace(/^gid:\/\/shopify\/Product\//, "");
  const baseSlug = `${template.template_key}-${productIdNumeric}`;

  let slug = baseSlug;
  let attempt = 1;
  while (true) {
    const clash = await db
      .select({ id: shopLandingPagesTable.id })
      .from(shopLandingPagesTable)
      .where(
        and(
          eq(shopLandingPagesTable.shop, shop),
          eq(shopLandingPagesTable.slug, slug),
        ),
      )
      .limit(1);
    if (clash.length === 0) break;
    attempt += 1;
    slug = `${baseSlug}-${attempt}`;
  }

  const inserted = await db
    .insert(shopLandingPagesTable)
    .values({
      shop,
      slug,
      template_id,
      type: template.type,
      title: template.name,
      product_gid,
      product_handle: productHandle ?? null,
      custom_settings: null,
      custom_css: null,
      is_active: false,
    })
    .returning();

  return inserted[0] as ShopLandingPage;
}

// ==========================================
// COMPILED CONFIG (storefront)
// ==========================================

export async function getCompiledLandingPageConfig(
  shop: string,
  slug: string,
): Promise<CompiledLandingPageConfig | null> {
  const page = await getShopLandingPageBySlug(shop, slug);
  if (!page) return null;

  const template = await getLandingTemplate(page.template_id);
  if (!template) return null;

  const settings = mergeComponentSettings(
    template.default_settings || {},
    page.custom_settings || null,
  );

  return {
    template,
    page,
    settings,
    customCSS: page.custom_css,
    isActive: page.is_active,
  };
}
