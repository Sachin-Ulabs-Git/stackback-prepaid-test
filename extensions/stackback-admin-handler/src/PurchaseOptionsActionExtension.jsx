import "@shopify/ui-extensions/preact";
import {useState, useEffect} from 'preact/hooks';

export default function PurchaseOptionsActionExtension() {
  const {close, data} = shopify;
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);

  const productId = data?.selected?.[0]?.id;

  useEffect(() => {
    if (productId) {
      detectAndRedirect();
    } else {
      setStatus('no_plan');
    }
  }, []);

  const detectAndRedirect = async () => {
    try {
      // Query selling plan groups on this product
      const res = await fetch("shopify:admin/api/graphql.json", {
        method: "POST",
        body: JSON.stringify({
          query: `query getSellingPlans($id: ID!) {
            product(id: $id) {
              sellingPlanGroups(first: 1) {
                edges {
                  node {
                    id
                  }
                }
              }
            }
          }`,
          variables: { id: productId }
        }),
      });

      if (!res.ok) {
        setError('Failed to query product');
        setStatus('error');
        return;
      }

      const result = await res.json();
      const edges = result?.data?.product?.sellingPlanGroups?.edges;

      if (!edges || edges.length === 0) {
        // No selling plan groups — redirect to create
        shopify.navigation.navigate(`/admin/apps/sb-prepaid/app/subscribe/new`);
        close();
        return;
      }

      const sellingPlanGroupId = edges[0].node.id;

      // Look up in DB to determine if subscription or bundle
      const detailsRes = await fetch(`/api/subscription-plans/get-plan-details`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          variantId: productId,
          sellingPlanGroupId: sellingPlanGroupId
        })
      });

      if (!detailsRes.ok) {
        // DB lookup failed — fallback to create
        shopify.navigation.navigate(`/admin/apps/sb-prepaid/app/subscribe/new`);
        close();
        return;
      }

      const details = await detailsRes.json();

      if (details.success && details.plan?.id) {
        if (details.type === 'bundle') {
          shopify.navigation.navigate(`/admin/apps/sb-prepaid/app/bundle/${details.plan.id}`);
        } else {
          shopify.navigation.navigate(`/admin/apps/sb-prepaid/app/subscribe/${details.plan.id}`);
        }
      } else {
        shopify.navigation.navigate(`/admin/apps/sb-prepaid/app/subscribe/new`);
      }

      close();
    } catch (err) {
      console.error('Error detecting plan:', err);
      setError('Something went wrong');
      setStatus('error');
    }
  };

  return (
    <s-admin-action>
      <s-button slot="secondary-actions" onClick={() => close()}>Close</s-button>
      <s-stack direction="block" gap="base">
        {status === 'loading' && (
          <s-text>Redirecting to plan editor...</s-text>
        )}
        {status === 'error' && (
          <s-banner heading="Error" tone="critical">
            <s-text>{error}</s-text>
          </s-banner>
        )}
      </s-stack>
    </s-admin-action>
  );
}
