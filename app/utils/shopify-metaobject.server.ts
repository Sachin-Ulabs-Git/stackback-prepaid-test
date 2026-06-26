/**
 * Global Metaobject Utility Functions
 *
 * Reusable functions for working with Shopify Metaobjects.
 * Can be used for portal settings, customer data, or any other metaobject needs.
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";

// ==========================================
// TYPES
// ==========================================

export type MetaobjectFieldType =
  | "boolean"
  | "color"
  | "date"
  | "date_time"
  | "dimension"
  | "file_reference"
  | "json"
  | "link"
  | "list.color"
  | "list.date"
  | "list.dimension"
  | "list.file_reference"
  | "list.metaobject_reference"
  | "list.number_decimal"
  | "list.number_integer"
  | "list.page_reference"
  | "list.product_reference"
  | "list.single_line_text_field"
  | "list.url"
  | "list.variant_reference"
  | "metaobject_reference"
  | "money"
  | "multi_line_text_field"
  | "number_decimal"
  | "number_integer"
  | "page_reference"
  | "product_reference"
  | "collection_reference"
  | "rating"
  | "rich_text_field"
  | "single_line_text_field"
  | "url"
  | "variant_reference"
  | "volume"
  | "weight";

export interface MetaobjectFieldDefinition {
  key: string;
  name: string;
  type: MetaobjectFieldType;
  description?: string;
  required?: boolean;
  validations?: Array<{ name: string; value: string }>;
}

export interface MetaobjectDefinitionConfig {
  type: string;
  name: string;
  description?: string;
  displayNameKey?: string;
  access?: {
    admin?: "PRIVATE" | "MERCHANT_READ" | "MERCHANT_READ_WRITE";
    storefront?: "NONE" | "PUBLIC_READ";
  };
  capabilities?: {
    publishable?: { enabled: boolean };
    translatable?: { enabled: boolean };
  };
  fieldDefinitions: MetaobjectFieldDefinition[];
}

export interface MetaobjectField {
  key: string;
  value: string;
}

// ==========================================
// DEFINITION MANAGEMENT
// ==========================================

/**
 * Check if a metaobject definition exists
 */
export async function metaobjectDefinitionExists(
  admin: AdminApiContext["admin"],
  type: string
): Promise<{ exists: boolean; id?: string }> {
  const response = await admin.graphql(`
    query GetMetaobjectDefinition($type: String!) {
      metaobjectDefinitionByType(type: $type) {
        id
        type
        name
        fieldDefinitions {
          key
          name
          type {
            name
          }
        }
      }
    }
  `, { variables: { type } });

  const data = await response.json();
  const definition = data.data?.metaobjectDefinitionByType;

  return {
    exists: !!definition?.id,
    id: definition?.id,
  };
}

/**
 * Get full metaobject definition details
 */
export async function getMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  type: string
): Promise<{
  id: string;
  type: string;
  name: string;
  fieldDefinitions: Array<{ key: string; name: string; type: string }>;
} | null> {
  const response = await admin.graphql(`
    query GetMetaobjectDefinition($type: String!) {
      metaobjectDefinitionByType(type: $type) {
        id
        type
        name
        fieldDefinitions {
          key
          name
          type {
            name
          }
        }
      }
    }
  `, { variables: { type } });

  const data = await response.json();
  const definition = data.data?.metaobjectDefinitionByType;

  if (!definition) return null;

  return {
    id: definition.id,
    type: definition.type,
    name: definition.name,
    fieldDefinitions: definition.fieldDefinitions.map((f: any) => ({
      key: f.key,
      name: f.name,
      type: f.type.name,
    })),
  };
}

/**
 * Create a new metaobject definition
 */
export async function createMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  config: MetaobjectDefinitionConfig
): Promise<{ success: boolean; id?: string; error?: string }> {
  // Check if already exists
  const { exists, id: existingId } = await metaobjectDefinitionExists(admin, config.type);
  if (exists) {
    return { success: true, id: existingId, error: "Definition already exists" };
  }

  const fieldDefinitions = config.fieldDefinitions.map(field => ({
    key: field.key,
    name: field.name,
    type: field.type,
    description: field.description || null,
    required: field.required || false,
    validations: field.validations || null,
  }));

  const response = await admin.graphql(`
    mutation CreateMetaobjectDefinition($definition: MetaobjectDefinitionCreateInput!) {
      metaobjectDefinitionCreate(definition: $definition) {
        metaobjectDefinition {
          id
          type
          name
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      definition: {
        type: config.type,
        name: config.name,
        description: config.description || null,
        displayNameKey: config.displayNameKey || null,
        access: config.access || {
          admin: "MERCHANT_READ",
          storefront: "PUBLIC_READ",
        },
        capabilities: config.capabilities || null,
        fieldDefinitions,
      }
    }
  });

  const data = await response.json();

  if (data.data?.metaobjectDefinitionCreate?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDefinitionCreate.userErrors;
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message}`).join(", ") };
  }

  const definitionId = data.data?.metaobjectDefinitionCreate?.metaobjectDefinition?.id;
  if (definitionId) {
    return { success: true, id: definitionId };
  }

  return { success: false, error: "Unknown error creating definition" };
}

/**
 * Delete a metaobject definition
 */
export async function deleteMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  type: string
): Promise<{ success: boolean; error?: string }> {
  const { exists, id } = await metaobjectDefinitionExists(admin, type);
  if (!exists || !id) {
    return { success: true }; // Already doesn't exist
  }

  const response = await admin.graphql(`
    mutation DeleteMetaobjectDefinition($id: ID!) {
      metaobjectDefinitionDelete(id: $id) {
        deletedId
        userErrors {
          field
          message
        }
      }
    }
  `, { variables: { id } });

  const data = await response.json();

  if (data.data?.metaobjectDefinitionDelete?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDefinitionDelete.userErrors;
    return { success: false, error: errors.map((e: any) => e.message).join(", ") };
  }

  return { success: true };
}

// ==========================================
// DEFINITION CAPABILITIES UPDATE
// ==========================================

/**
 * Update metaobject definition capabilities (e.g., enable publishable)
 */
export async function updateDefinitionCapabilities(
  admin: AdminApiContext["admin"],
  type: string,
  capabilities: {
    publishable?: { enabled: boolean };
    translatable?: { enabled: boolean };
  }
): Promise<{ success: boolean; error?: string }> {
  const definition = await getMetaobjectDefinition(admin, type);
  if (!definition) {
    return { success: false, error: `Definition not found: ${type}` };
  }

  const response = await admin.graphql(`
    mutation UpdateMetaobjectDefinitionCapabilities($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
      metaobjectDefinitionUpdate(id: $id, definition: $definition) {
        metaobjectDefinition {
          id
          capabilities {
            publishable {
              enabled
            }
          }
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      id: definition.id,
      definition: {
        capabilities,
      }
    }
  });

  const data = await response.json();

  if (data.data?.metaobjectDefinitionUpdate?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDefinitionUpdate.userErrors;
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message}`).join(", ") };
  }

  return { success: true };
}

// ==========================================
// FIELD MANAGEMENT (Add/Remove from Definition)
// ==========================================

/**
 * Add fields to an existing metaobject definition
 */
export async function addFieldsToDefinition(
  admin: AdminApiContext["admin"],
  type: string,
  fields: MetaobjectFieldDefinition[]
): Promise<{ success: boolean; error?: string }> {
  const definition = await getMetaobjectDefinition(admin, type);
  if (!definition) {
    return { success: false, error: `Definition not found: ${type}` };
  }

  // Filter out fields that already exist
  const existingKeys = new Set(definition.fieldDefinitions.map(f => f.key));
  const newFields = fields.filter(f => !existingKeys.has(f.key));

  if (newFields.length === 0) {
    return { success: true, error: "All fields already exist" };
  }

  const fieldDefinitions = newFields.map(field => ({
    create: {
      key: field.key,
      name: field.name,
      type: field.type,
      description: field.description || null,
      required: field.required || false,
      validations: field.validations || null,
    }
  }));

  const response = await admin.graphql(`
    mutation UpdateMetaobjectDefinition($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
      metaobjectDefinitionUpdate(id: $id, definition: $definition) {
        metaobjectDefinition {
          id
          fieldDefinitions {
            key
            name
          }
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      id: definition.id,
      definition: {
        fieldDefinitions,
      }
    }
  });

  const data = await response.json();

  if (data.data?.metaobjectDefinitionUpdate?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDefinitionUpdate.userErrors;
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message}`).join(", ") };
  }

  return { success: true };
}

/**
 * Remove fields from an existing metaobject definition
 */
export async function removeFieldsFromDefinition(
  admin: AdminApiContext["admin"],
  type: string,
  fieldKeys: string[]
): Promise<{ success: boolean; error?: string }> {
  const definition = await getMetaobjectDefinition(admin, type);
  if (!definition) {
    return { success: false, error: `Definition not found: ${type}` };
  }

  // Filter to only fields that exist
  const existingKeys = new Set(definition.fieldDefinitions.map(f => f.key));
  const keysToRemove = fieldKeys.filter(k => existingKeys.has(k));

  if (keysToRemove.length === 0) {
    return { success: true, error: "No matching fields to remove" };
  }

  const fieldDefinitions = keysToRemove.map(key => ({
    delete: { key }
  }));

  const response = await admin.graphql(`
    mutation UpdateMetaobjectDefinition($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
      metaobjectDefinitionUpdate(id: $id, definition: $definition) {
        metaobjectDefinition {
          id
          fieldDefinitions {
            key
            name
          }
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      id: definition.id,
      definition: {
        fieldDefinitions,
      }
    }
  });

  const data = await response.json();

  if (data.data?.metaobjectDefinitionUpdate?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDefinitionUpdate.userErrors;
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message}`).join(", ") };
  }

  return { success: true };
}

/**
 * Update fields in an existing metaobject definition
 */
export async function updateFieldsInDefinition(
  admin: AdminApiContext["admin"],
  type: string,
  fields: Array<{ key: string; name?: string; description?: string }>
): Promise<{ success: boolean; error?: string }> {
  const definition = await getMetaobjectDefinition(admin, type);
  if (!definition) {
    return { success: false, error: `Definition not found: ${type}` };
  }

  const existingKeys = new Set(definition.fieldDefinitions.map(f => f.key));
  const fieldsToUpdate = fields.filter(f => existingKeys.has(f.key));

  if (fieldsToUpdate.length === 0) {
    return { success: true, error: "No matching fields to update" };
  }

  const fieldDefinitions = fieldsToUpdate.map(field => ({
    update: {
      key: field.key,
      name: field.name,
      description: field.description,
    }
  }));

  const response = await admin.graphql(`
    mutation UpdateMetaobjectDefinition($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
      metaobjectDefinitionUpdate(id: $id, definition: $definition) {
        metaobjectDefinition {
          id
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      id: definition.id,
      definition: {
        fieldDefinitions,
      }
    }
  });

  const data = await response.json();

  if (data.data?.metaobjectDefinitionUpdate?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDefinitionUpdate.userErrors;
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message}`).join(", ") };
  }

  return { success: true };
}

// ==========================================
// METAOBJECT INSTANCE MANAGEMENT
// ==========================================

/**
 * Get a metaobject by handle
 */
export async function getMetaobjectByHandle(
  admin: AdminApiContext["admin"],
  type: string,
  handle: string
): Promise<{ id: string; handle: string; fields: Record<string, string> } | null> {
  const response = await admin.graphql(`
    query GetMetaobject($handle: MetaobjectHandleInput!) {
      metaobjectByHandle(handle: $handle) {
        id
        handle
        fields {
          key
          value
        }
      }
    }
  `, {
    variables: {
      handle: { type, handle }
    }
  });

  const data = await response.json();
  const metaobject = data.data?.metaobjectByHandle;

  if (!metaobject) return null;

  const fields: Record<string, string> = {};
  for (const field of metaobject.fields || []) {
    fields[field.key] = field.value;
  }

  return {
    id: metaobject.id,
    handle: metaobject.handle,
    fields,
  };
}

/**
 * Create or update a metaobject instance
 */
export async function upsertMetaobject(
  admin: AdminApiContext["admin"],
  type: string,
  handle: string,
  fields: MetaobjectField[]
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (type.includes("landing_") || type.includes("portal_banner_slide")) {
    console.log('[LANDING-SYNC] upsertMetaobject:graphql-call', JSON.stringify({
      type,
      handle,
      fieldKeys: fields.map(f => f.key),
      fieldsCount: fields.length,
    }));
  }
  const response = await admin.graphql(`
    mutation UpsertMetaobject($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
      metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
        metaobject {
          id
          handle
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      handle: { type, handle },
      metaobject: {
        fields,
        capabilities: {
          publishable: {
            status: "ACTIVE"
          }
        }
      }
    }
  });

  const data = await response.json();

  if (data.errors) {
    console.log('[META] upsertMetaobject graphqlErrors:', JSON.stringify({
      type,
      handle,
      errors: data.errors,
    }, null, 2));
    return { success: false, error: `GraphQL errors: ${JSON.stringify(data.errors)}` };
  }

  if (data.data?.metaobjectUpsert?.userErrors?.length > 0) {
    const errors = data.data.metaobjectUpsert.userErrors;
    console.log('[META] upsertMetaobject userErrors:', JSON.stringify({
      type,
      handle,
      userErrors: errors,
    }, null, 2));
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message} (code: ${e.code})`).join(", ") };
  }

  const metaobjectId = data.data?.metaobjectUpsert?.metaobject?.id;
  if (metaobjectId) {
    return { success: true, id: metaobjectId };
  }

  return { success: false, error: "Unknown error upserting metaobject" };
}

/**
 * Delete a metaobject instance by ID
 */
export async function deleteMetaobject(
  admin: AdminApiContext["admin"],
  id: string
): Promise<{ success: boolean; error?: string }> {
  const response = await admin.graphql(`
    mutation DeleteMetaobject($id: ID!) {
      metaobjectDelete(id: $id) {
        deletedId
        userErrors {
          field
          message
        }
      }
    }
  `, { variables: { id } });

  const data = await response.json();

  if (data.data?.metaobjectDelete?.userErrors?.length > 0) {
    const errors = data.data.metaobjectDelete.userErrors;
    return { success: false, error: errors.map((e: any) => e.message).join(", ") };
  }

  return { success: true };
}

/**
 * Delete a metaobject instance by handle
 */
export async function deleteMetaobjectByHandle(
  admin: AdminApiContext["admin"],
  type: string,
  handle: string
): Promise<{ success: boolean; error?: string }> {
  const existing = await getMetaobjectByHandle(admin, type, handle);
  if (!existing) {
    return { success: true }; // Already doesn't exist
  }

  return deleteMetaobject(admin, existing.id);
}

/**
 * List all metaobject handles for a given type (paginated).
 * Returns a Set of handle strings for fast lookup.
 */
export async function listMetaobjectHandles(
  admin: AdminApiContext["admin"],
  type: string
): Promise<Set<string>> {
  const handles = new Set<string>();
  let cursor: string | null = null;
  let hasNextPage = true;

  try {
    while (hasNextPage) {
      const response = await admin.graphql(`
        query ListMetaobjectHandles($type: String!, $first: Int!, $after: String) {
          metaobjects(type: $type, first: $first, after: $after) {
            nodes {
              handle
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `, {
        variables: {
          type,
          first: 100,
          after: cursor,
        }
      });

      const data = await response.json();
      const entries = data.data?.metaobjects?.nodes || [];
      const pageInfo = data.data?.metaobjects?.pageInfo;

      for (const entry of entries) {
        handles.add(entry.handle);
      }

      hasNextPage = pageInfo?.hasNextPage || false;
      cursor = pageInfo?.endCursor || null;
    }
  } catch {
    // ignore
  }

  return handles;
}

/**
 * List every metaobject of a type WITH its fields, in one paginated sweep.
 * Same query shape as listMetaobjectHandles but also pulls `fields { key value }`,
 * so the drift detector gets handle + id + fields for an entire type in ~1 call
 * per 100 instances instead of a per-handle read each. Read-only.
 */
export async function listMetaobjectsWithFields(
  admin: AdminApiContext["admin"],
  type: string
): Promise<Array<{ id: string; handle: string; fields: Record<string, string> }>> {
  const out: Array<{ id: string; handle: string; fields: Record<string, string> }> = [];
  let cursor: string | null = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const response = await admin.graphql(`
      query ListMetaobjectsWithFields($type: String!, $first: Int!, $after: String) {
        metaobjects(type: $type, first: $first, after: $after) {
          nodes {
            id
            handle
            fields { key value }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    `, {
      variables: { type, first: 100, after: cursor }
    });

    const data = await response.json();
    const nodes = data.data?.metaobjects?.nodes || [];
    const pageInfo = data.data?.metaobjects?.pageInfo;

    for (const node of nodes) {
      const fields: Record<string, string> = {};
      for (const f of node.fields || []) fields[f.key] = f.value ?? "";
      out.push({ id: node.id, handle: node.handle, fields });
    }

    hasNextPage = pageInfo?.hasNextPage || false;
    cursor = pageInfo?.endCursor || null;
  }

  return out;
}

/**
 * Clear all variant purchase option metafields across the store.
 * Used on reinstall to remove orphaned metaobject references from a previous install.
 * Keeps the metafield definition intact — only deletes the values.
 */
export async function clearAllPurchaseOptionMetafields(
  admin: AdminApiContext["admin"]
): Promise<{ success: boolean; deletedCount: number; error?: string }> {
  let cursor: string | null = null;
  let hasNextPage = true;
  let deletedCount = 0;

  try {
    while (hasNextPage) {
      const response = await admin.graphql(`#graphql
        query VariantMetafieldInstances($after: String) {
          metafieldDefinition(
            identifier: {
              ownerType: PRODUCTVARIANT
              namespace: "${PURCHASE_OPTIONS_METAFIELD.namespace}"
              key: "${PURCHASE_OPTIONS_METAFIELD.key}"
            }
          ) {
            metafields(first: 250, after: $after) {
              pageInfo { hasNextPage endCursor }
              nodes {
                owner {
                  ... on ProductVariant { id }
                }
              }
            }
          }
        }
      `, { variables: { after: cursor } });

      const json = await response.json();
      const def = json.data?.metafieldDefinition;
      if (!def) {
        break;
      }

      const nodes = def.metafields?.nodes || [];
      const pageInfo = def.metafields?.pageInfo;
      hasNextPage = pageInfo?.hasNextPage || false;
      cursor = pageInfo?.endCursor || null;

      if (nodes.length === 0) break;

      const identifiers = nodes
        .filter((n: any) => n.owner?.id)
        .map((n: any) => ({
          ownerId: n.owner.id,
          namespace: PURCHASE_OPTIONS_METAFIELD.namespace,
          key: PURCHASE_OPTIONS_METAFIELD.key,
        }));

      if (identifiers.length === 0) continue;

      const deleteResponse = await admin.graphql(`#graphql
        mutation MetafieldsBulkDelete($metafields: [MetafieldIdentifierInput!]!) {
          metafieldsDelete(metafields: $metafields) {
            deletedMetafields { ownerId }
            userErrors { field message }
          }
        }
      `, { variables: { metafields: identifiers } });

      const deleteJson = await deleteResponse.json();
      deletedCount += deleteJson.data?.metafieldsDelete?.deletedMetafields?.length || 0;
    }

    return { success: true, deletedCount };
  } catch (error: any) {
    return { success: false, deletedCount, error: error.message };
  }
}

// ==========================================
// VALUE CONVERSION HELPERS
// ==========================================

/**
 * Convert JavaScript value to metaobject field string value
 */
export function toMetaobjectValue(value: any, type: MetaobjectFieldType): string {
  if (value === null || value === undefined) {
    return "";
  }

  switch (type) {
    case "boolean":
      return value ? "true" : "false";

    case "json":
      return typeof value === "string" ? value : JSON.stringify(value);

    case "list.product_reference":
    case "list.variant_reference":
    case "list.file_reference":
    case "list.metaobject_reference":
    case "list.color":
    case "list.single_line_text_field":
      return Array.isArray(value) ? JSON.stringify(value) : String(value);

    case "number_integer":
      return String(Math.round(Number(value)));

    case "number_decimal":
      return String(Number(value));

    default:
      return String(value);
  }
}

/**
 * Convert metaobject field string value to JavaScript value
 */
export function fromMetaobjectValue(value: string | null, type: MetaobjectFieldType): any {
  if (value === null || value === undefined || value === "") {
    // Return appropriate default for type
    switch (type) {
      case "boolean": return false;
      case "json": return {};
      case "list.product_reference":
      case "list.variant_reference":
      case "list.file_reference":
      case "list.metaobject_reference":
      case "list.color":
      case "list.single_line_text_field":
        return [];
      case "number_integer":
      case "number_decimal":
        return 0;
      default:
        return null;
    }
  }

  switch (type) {
    case "boolean":
      return value === "true";

    case "json":
      try {
        return JSON.parse(value);
      } catch {
        return {};
      }

    case "list.product_reference":
    case "list.variant_reference":
    case "list.file_reference":
    case "list.metaobject_reference":
    case "list.color":
    case "list.single_line_text_field":
      try {
        return JSON.parse(value);
      } catch {
        return [];
      }

    case "number_integer":
      return parseInt(value, 10) || 0;

    case "number_decimal":
      return parseFloat(value) || 0;

    default:
      return value;
  }
}

// ==========================================
// VARIANT PURCHASE OPTIONS METAFIELD
// ==========================================

/**
 * Metafield configuration for variant purchase options
 * Stores references to bundle and subscribe metaobjects
 */
export const PURCHASE_OPTIONS_METAFIELD = {
  namespace: "$app:purchase_options",
  key: "metaobjects",
  type: "list.mixed_reference",
};

/**
 * Get variant metaobject references
 */
export async function getVariantPurchaseOptions(
  admin: AdminApiContext["admin"],
  variantId: string
): Promise<string[]> {
  const response = await admin.graphql(`
    query GetVariantMetafield($variantId: ID!, $namespace: String!, $key: String!) {
      productVariant(id: $variantId) {
        metafield(namespace: $namespace, key: $key) {
          value
        }
      }
    }
  `, {
    variables: {
      variantId,
      namespace: PURCHASE_OPTIONS_METAFIELD.namespace,
      key: PURCHASE_OPTIONS_METAFIELD.key,
    },
  });

  const data = await response.json();
  const value = data.data?.productVariant?.metafield?.value;

  if (!value) return [];

  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

/**
 * Set variant metaobject references (replaces existing)
 */
export async function setVariantPurchaseOptions(
  admin: AdminApiContext["admin"],
  variantId: string,
  metaobjectIds: string[]
): Promise<{ success: boolean; error?: string }> {
  const response = await admin.graphql(`
    mutation SetVariantMetafield($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields {
          id
          key
          namespace
          value
        }
        userErrors {
          field
          message
          code
        }
      }
    }
  `, {
    variables: {
      metafields: [
        {
          ownerId: variantId,
          namespace: PURCHASE_OPTIONS_METAFIELD.namespace,
          key: PURCHASE_OPTIONS_METAFIELD.key,
          type: PURCHASE_OPTIONS_METAFIELD.type,
          value: JSON.stringify(metaobjectIds),
        },
      ],
    },
  });

  const data = await response.json();

  if (data.data?.metafieldsSet?.userErrors?.length > 0) {
    const errors = data.data.metafieldsSet.userErrors;
    return { success: false, error: errors.map((e: any) => `${e.field}: ${e.message}`).join(", ") };
  }

  return { success: true };
}

/**
 * Add a metaobject reference to variant (preserves existing)
 */
export async function addVariantPurchaseOption(
  admin: AdminApiContext["admin"],
  variantId: string,
  metaobjectId: string
): Promise<{ success: boolean; error?: string }> {
  const existing = await getVariantPurchaseOptions(admin, variantId);

  // Don't add duplicates
  if (existing.includes(metaobjectId)) {
    return { success: true };
  }

  const updated = [...existing, metaobjectId];
  return setVariantPurchaseOptions(admin, variantId, updated);
}

/**
 * Remove a metaobject reference from variant
 */
export async function removeVariantPurchaseOption(
  admin: AdminApiContext["admin"],
  variantId: string,
  metaobjectId: string
): Promise<{ success: boolean; error?: string }> {
  console.log("[removeVariantPurchaseOption] start", { variantId, metaobjectId });

  const existing = await getVariantPurchaseOptions(admin, variantId);
  const updated = existing.filter(id => id !== metaobjectId);

  console.log("[removeVariantPurchaseOption] existing refs", {
    variantId,
    metaobjectId,
    existing,
    existingCount: existing.length,
    willRemove: existing.length !== updated.length,
  });

  if (updated.length === existing.length) {
    console.log("[removeVariantPurchaseOption] no-op: metaobjectId not present", { variantId, metaobjectId });
    return { success: true };
  }

  const result = await setVariantPurchaseOptions(admin, variantId, updated);
  console.log("[removeVariantPurchaseOption] result", {
    variantId,
    metaobjectId,
    success: result.success,
    error: result.error,
    newCount: updated.length,
  });
  return result;
}

/**
 * Update variant with multiple metaobject references at once
 * Useful for syncing a subscription/bundle that has multiple variants
 */
export async function syncVariantsPurchaseOptions(
  admin: AdminApiContext["admin"],
  variantMetaobjectMap: Array<{ variantId: string; metaobjectId: string }>
): Promise<{ success: boolean; errors?: string[] }> {
  // Group by variant to batch operations
  const variantMap = new Map<string, string[]>();

  for (const { variantId, metaobjectId } of variantMetaobjectMap) {
    const existing = variantMap.get(variantId) || [];
    if (!existing.includes(metaobjectId)) {
      existing.push(metaobjectId);
    }
    variantMap.set(variantId, existing);
  }

  const errors: string[] = [];

  // For each variant, get existing and merge with new
  for (const [variantId, newIds] of variantMap) {
    const existing = await getVariantPurchaseOptions(admin, variantId);
    const merged = [...new Set([...existing, ...newIds])];

    const result = await setVariantPurchaseOptions(admin, variantId, merged);
    if (!result.success && result.error) {
      errors.push(`${variantId}: ${result.error}`);
    }
  }

  return { success: errors.length === 0, errors: errors.length > 0 ? errors : undefined };
}

/**
 * Batch fetch variant purchase option metafield for ALL variants in 1 API call.
 * Uses nodes(ids:) pattern — same as batchGetVariantMetafields in Subscribe.server.ts.
 */
export async function batchGetVariantPurchaseOptions(
  admin: AdminApiContext["admin"],
  variantIds: string[]
): Promise<Map<string, string[]>> {
  if (variantIds.length === 0) return new Map();

  const response = await admin.graphql(`#graphql
    query GetVariantPurchaseOptions($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on ProductVariant {
          id
          metafield(namespace: "${PURCHASE_OPTIONS_METAFIELD.namespace}", key: "${PURCHASE_OPTIONS_METAFIELD.key}") {
            value
          }
        }
      }
    }
  `, { variables: { ids: variantIds } });

  const json = await response.json();
  const result = new Map<string, string[]>();
  for (const node of (json.data?.nodes || [])) {
    if (node?.id) {
      let parsed: string[] = [];
      if (node.metafield?.value) {
        try { parsed = JSON.parse(node.metafield.value); } catch {}
      }
      result.set(node.id, parsed);
    }
  }
  return result;
}

/**
 * Batch write variant purchase option metafield for ALL variants in 1 API call.
 * Uses metafieldsSet pattern — same as batchUpdateVariantMetafields in Subscribe.server.ts.
 */
export async function batchSetVariantPurchaseOptions(
  admin: AdminApiContext["admin"],
  updates: Array<{ variantId: string; metaobjectIds: string[] }>
): Promise<{ success: boolean; errors?: string[] }> {
  if (updates.length === 0) return { success: true };

  const allMetafields = updates.map(u => ({
    ownerId: u.variantId,
    namespace: PURCHASE_OPTIONS_METAFIELD.namespace,
    key: PURCHASE_OPTIONS_METAFIELD.key,
    type: PURCHASE_OPTIONS_METAFIELD.type,
    value: JSON.stringify(u.metaobjectIds),
  }));

  // Shopify limits metafieldsSet to 25 metafields per call
  const BATCH_SIZE = 25;
  const allErrors: string[] = [];

  for (let i = 0; i < allMetafields.length; i += BATCH_SIZE) {
    const metafields = allMetafields.slice(i, i + BATCH_SIZE);
    const response = await admin.graphql(`#graphql
      mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields { id }
          userErrors { field message code }
        }
      }
    `, { variables: { metafields } });

    const json = await response.json();
    const userErrors = json.data?.metafieldsSet?.userErrors || [];
    if (userErrors.length > 0) {
      allErrors.push(...userErrors.map((e: any) => `${e.field}: ${e.message}`));
    }
  }

  if (allErrors.length > 0) {
    return { success: false, errors: allErrors };
  }
  return { success: true };
}

/**
 * Batch add a metaobject reference to multiple variants' purchase options.
 * Replaces the sequential addVariantPurchaseOption() loop:
 *   1 batch READ (all variants) + in-memory merge + 1 batch WRITE (changed variants only)
 *   = 2 API calls instead of 2 × N sequential calls.
 */
export async function batchAddVariantPurchaseOptions(
  admin: AdminApiContext["admin"],
  pairs: Array<{ variantId: string; metaobjectId: string }>
): Promise<{ success: boolean; errors?: string[] }> {
  if (pairs.length === 0) return { success: true };

  const variantIds = [...new Set(pairs.map(p => p.variantId))];

  // 1 API call: batch read all existing purchase options
  const existingMap = await batchGetVariantPurchaseOptions(admin, variantIds);

  // Merge: for each variant, add the new metaobject ID (deduplicate)
  const mergedMap = new Map<string, Set<string>>();
  for (const vid of variantIds) {
    mergedMap.set(vid, new Set(existingMap.get(vid) || []));
  }
  for (const { variantId, metaobjectId } of pairs) {
    mergedMap.get(variantId)!.add(metaobjectId);
  }

  // Only write variants that actually changed
  const updates: Array<{ variantId: string; metaobjectIds: string[] }> = [];
  for (const [vid, merged] of mergedMap) {
    const existing = existingMap.get(vid) || [];
    const mergedArr = [...merged];
    if (mergedArr.length !== existing.length || !mergedArr.every(id => existing.includes(id))) {
      updates.push({ variantId: vid, metaobjectIds: mergedArr });
    }
  }

  if (updates.length === 0) return { success: true };

  // 1 API call: batch write all updated purchase options
  return batchSetVariantPurchaseOptions(admin, updates);
}
