import "@shopify/ui-extensions/preact";
import {render} from 'preact';
import {useState, useEffect} from 'preact/hooks';

export default async () => {
  render(<Extension />, document.body);
}

function Extension() {
  const {data} = shopify;
  const [hasSubscriptions, setHasSubscriptions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [customerId, setCustomerId] = useState(null);

  useEffect(() => {
    if (data?.selected && data.selected.length > 0) {
      const customer = data.selected[0];
      checkCustomerSubscriptions(customer);
    } else {
      setLoading(false);
    }
  }, []);

  const checkCustomerSubscriptions = async (customer) => {
    try {
      const res = await fetch("shopify:admin/api/graphql.json", {
        method: "POST",
        body: JSON.stringify({
          query: `query GetCustomerTags($customerId: ID!) {
            customer(id: $customerId) {
              id
              tags
            }
          }`,
          variables: { customerId: customer.id }
        }),
      });

      if (!res.ok) {
        setLoading(false);
        return;
      }

      const result = await res.json();
      const customerData = result?.data?.customer;
      if (!customerData) {
        setLoading(false);
        return;
      }

      const customerTags = customerData.tags || [];
      const subscriptionTags = customerTags.filter(tag => tag.startsWith('subscription-id-'));

      setHasSubscriptions(subscriptionTags.length > 0);
      setCustomerId(customer.id);
      setLoading(false);
    } catch (err) {
      console.error('Error checking customer subscriptions:', err);
      setLoading(false);
    }
  };

  const handleViewSubscriptions = () => {
    if (!customerId) return;
    const numericId = customerId.replace('gid://shopify/Customer/', '');
    const customerUrl = `/admin/apps/sb-prepaid/app/customer/${numericId}`;
    if (shopify.navigation) {
      shopify.navigation.navigate(customerUrl);
    }
  };

  if (loading) {
    return (
      <s-admin-block heading="Customer Subscriptions">
        <s-stack direction="block">
          <s-text>Checking for subscriptions...</s-text>
        </s-stack>
      </s-admin-block>
    );
  }

  if (!hasSubscriptions) {
    return (
      <s-admin-block heading="Customer Subscriptions">
        <s-stack direction="block">
          <s-text color="subdued">This customer has no subscriptions.</s-text>
        </s-stack>
      </s-admin-block>
    );
  }

  return (
    <s-admin-block heading="Customer Subscriptions">
      <s-stack direction="block" gap="base">
        <s-text type="strong">
          This customer has subscription orders.
        </s-text>
        <s-button onClick={handleViewSubscriptions} variant="primary">
          View Customer Subscriptions
        </s-button>
      </s-stack>
    </s-admin-block>
  );
}
