import "@shopify/ui-extensions/preact";
import {render} from 'preact';
import {useState, useEffect} from 'preact/hooks';

export default async () => {
  render(<Extension />, document.body);
}

function Extension() {
  const {data} = shopify;
  const [subscriptions, setSubscriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (data?.selected && data.selected.length > 0) {
      fetchOrderDetailsAndParseSubscriptions(data.selected[0]);
    } else {
      setLoading(false);
    }
  }, []);

  const fetchOrderDetailsAndParseSubscriptions = async (order) => {
    try {
      const res = await fetch("shopify:admin/api/graphql.json", {
        method: "POST",
        body: JSON.stringify({
          query: `query getOrderDetails($orderId: ID!) {
            order(id: $orderId) {
              id
              name
              tags
              createdAt
              customer {
                id
                displayName
                email
              }
            }
          }`,
          variables: { orderId: order.id }
        }),
      });

      if (!res.ok) {
        setLoading(false);
        return;
      }

      const result = await res.json();
      const fullOrder = result?.data?.order;
      if (!fullOrder) {
        setLoading(false);
        return;
      }

      parseOrderSubscriptions(fullOrder);
    } catch (err) {
      console.error('GraphQL query failed:', err);
      setError('Failed to fetch order details');
      setLoading(false);
    }
  };

  const parseOrderSubscriptions = (order) => {
    try {
      const tags = order.tags || [];
      const isParent = tags.includes('parent');
      const isChild = tags.includes('child');

      if (!isParent && !isChild) {
        setLoading(false);
        return;
      }

      const subscriptionIds = tags
        .filter(tag => tag.startsWith('id-'))
        .map(tag => tag.replace('id-', ''))
        .filter(id => !isNaN(parseInt(id)))
        .map(id => parseInt(id));

      if (subscriptionIds.length === 0) {
        setLoading(false);
        return;
      }

      const subscriptionInfoList = subscriptionIds.map(subscriptionId => ({
        subscriptionId,
        subscriptionCode: `SUB-${subscriptionId}`,
        customer: order.customer?.displayName || 'Unknown Customer',
        type: isParent ? 'parent' : 'child',
      }));

      setSubscriptions(subscriptionInfoList);
      setLoading(false);
    } catch (err) {
      console.error('Error parsing subscriptions:', err);
      setError('Failed to load subscription information');
      setLoading(false);
    }
  };

  const handleSubscriptionClick = (subscriptionId) => {
    const subscriptionUrl = `/admin/apps/sb-prepaid/app/subscribe-order/${subscriptionId}`;
    if (shopify.navigation) {
      shopify.navigation.navigate(subscriptionUrl);
    }
  };

  if (loading) {
    return (
      <s-admin-block heading="Subscription Orders">
        <s-stack direction="block">
          <s-text>Loading subscription information...</s-text>
        </s-stack>
      </s-admin-block>
    );
  }

  if (error) {
    return (
      <s-admin-block heading="Subscription Orders">
        <s-stack direction="block">
          <s-text color="critical">{error}</s-text>
        </s-stack>
      </s-admin-block>
    );
  }

  if (subscriptions.length === 0) {
    return (
      <s-admin-block heading="Subscription Orders">
        <s-stack direction="block">
          <s-text color="subdued">This order is not associated with any subscriptions.</s-text>
        </s-stack>
      </s-admin-block>
    );
  }

  return (
    <s-admin-block heading="Subscription Orders">
      <s-stack direction="block" gap="base">
        <s-text type="strong">
          {subscriptions.length === 1
            ? 'This order is linked to a subscription:'
            : `This order is linked to ${subscriptions.length} subscriptions:`
          }
        </s-text>

        {subscriptions.map((subscription, index) => (
          <s-stack direction="block" gap="small" key={subscription.subscriptionId}>
            {index > 0 && <s-divider />}
            <s-stack direction="inline" gap="base">
              <s-text type="strong">
                Subscription ID: {subscription.subscriptionId}
              </s-text>
              <s-text color="subdued">
                ({subscription.customer})
              </s-text>
            </s-stack>
            <s-button onClick={() => handleSubscriptionClick(subscription.subscriptionId)} variant="primary">
              View Subscription Details
            </s-button>
          </s-stack>
        ))}

        {subscriptions.length > 1 && (
          <s-text color="subdued">
            Multiple subscriptions found - each can be managed independently.
          </s-text>
        )}
      </s-stack>
    </s-admin-block>
  );
}
