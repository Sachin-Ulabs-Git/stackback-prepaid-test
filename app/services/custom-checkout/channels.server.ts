// Custom-checkout adapter — sales-channel publishing for the dummy product.
//
// The dummy product starts unpublished. The merchant picks which sales channels
// to publish it on. Publication state lives on Shopify (survives productSet
// resyncs), so there's no DB persistence — live state is the source of truth.

type Admin = { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> };

export interface ChannelUserError {
  field?: string[] | null;
  message: string;
}

export interface SetChannelsResult {
  ok: boolean;
  publishedTo: string[];
  unpublishedFrom: string[];
  userErrors: ChannelUserError[];
}

const PUBLICATIONS_QUERY = `#graphql
  query CustomCheckoutPublications {
    publications(first: 50) { edges { node { id name } } }
  }`;

const PRODUCT_CHANNELS_QUERY = `#graphql
  query CustomCheckoutProductChannels($id: ID!) {
    product(id: $id) {
      resourcePublicationsV2(first: 50) {
        edges { node { publication { id } isPublished } }
      }
    }
  }`;

const PUBLISH_MUTATION = `#graphql
  mutation CustomCheckoutPublish($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) {
      userErrors { field message }
    }
  }`;

const UNPUBLISH_MUTATION = `#graphql
  mutation CustomCheckoutUnpublish($id: ID!, $input: [PublicationInput!]!) {
    publishableUnpublish(id: $id, input: $input) {
      userErrors { field message }
    }
  }`;

/** All sales channels (publications) on the shop. */
export async function listPublications(admin: Admin): Promise<{ id: string; name: string }[]> {
  const res = await admin.graphql(PUBLICATIONS_QUERY);
  const json: any = await res.json();
  return (json?.data?.publications?.edges ?? [])
    .map((e: any) => e?.node)
    .filter((n: any) => n?.id)
    .map((n: any) => ({ id: n.id, name: n.name }));
}

/** Publication ids the product is currently published to. */
export async function getProductChannelIds(admin: Admin, productId: string): Promise<string[]> {
  const res = await admin.graphql(PRODUCT_CHANNELS_QUERY, { variables: { id: productId } });
  const json: any = await res.json();
  return (json?.data?.product?.resourcePublicationsV2?.edges ?? [])
    .filter((e: any) => e?.node?.isPublished && e?.node?.publication?.id)
    .map((e: any) => e.node.publication.id);
}

/**
 * Publish the product to exactly `desiredIds` — adds the ones it's missing,
 * removes the ones it shouldn't be on. Diff computed from live Shopify state.
 */
export async function setProductChannels(
  admin: Admin,
  productId: string,
  desiredIds: string[],
): Promise<SetChannelsResult> {
  const desired = new Set(desiredIds);
  let current: string[];
  try {
    current = await getProductChannelIds(admin, productId);
  } catch (e) {
    return { ok: false, publishedTo: [], unpublishedFrom: [], userErrors: [{ message: e instanceof Error ? e.message : String(e) }] };
  }
  const currentSet = new Set(current);

  const toAdd = [...desired].filter(id => !currentSet.has(id));
  const toRemove = current.filter(id => !desired.has(id));

  const userErrors: ChannelUserError[] = [];

  if (toAdd.length > 0) {
    try {
      const res = await admin.graphql(PUBLISH_MUTATION, {
        variables: { id: productId, input: toAdd.map(publicationId => ({ publicationId })) },
      });
      const json: any = await res.json();
      userErrors.push(...(json?.data?.publishablePublish?.userErrors ?? []));
    } catch (e) {
      userErrors.push({ message: `Publish failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  if (toRemove.length > 0) {
    try {
      const res = await admin.graphql(UNPUBLISH_MUTATION, {
        variables: { id: productId, input: toRemove.map(publicationId => ({ publicationId })) },
      });
      const json: any = await res.json();
      userErrors.push(...(json?.data?.publishableUnpublish?.userErrors ?? []));
    } catch (e) {
      userErrors.push({ message: `Unpublish failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  return {
    ok: userErrors.length === 0,
    publishedTo: toAdd,
    unpublishedFrom: toRemove,
    userErrors,
  };
}
