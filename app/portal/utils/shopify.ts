export function normalizeGid(id: string): string {
  return String(id).startsWith("gid://") ? id : `gid://shopify/ProductVariant/${id}`;
}

export async function fetchVariantImages(admin: any, variantIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniqueGids = [...new Set(variantIds.filter(Boolean).map(normalizeGid))];
  if (uniqueGids.length === 0) return map;

  try {
    const response = await admin.graphql(`
      query GetVariantImages($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on ProductVariant {
            id
            image { url }
            product {
              featuredImage { url }
            }
          }
        }
      }
    `, { variables: { ids: uniqueGids } });

    const { data } = await response.json();
    for (const node of (data?.nodes || [])) {
      if (node?.id) {
        const img = node.image?.url || node.product?.featuredImage?.url;
        if (img) map.set(node.id, img);
      }
    }
  } catch (e) {
    console.error("[fetchVariantImages] Error:", e);
  }

  return map;
}
