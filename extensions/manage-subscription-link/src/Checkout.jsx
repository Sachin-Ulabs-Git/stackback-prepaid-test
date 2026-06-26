import '@shopify/ui-extensions/preact';
import {render} from 'preact';

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const lines = shopify.lines?.value || [];

  const isSubscriptionOrder = lines.some(line => {
    const attrs = line.attributes || [];
    return attrs.some(attr => attr.key === '_sb');
  });

  if (!isSubscriptionOrder) return null;

  const portalUrl = shopify.shop?.myshopifyDomain
    ? `https://${shopify.shop.myshopifyDomain}/apps/stackback-portal`
    : '';

  return (
    <s-stack direction="block" gap="base">
      <s-banner heading="Subscription Created!" tone="success"></s-banner>
      {portalUrl && (
        <s-button href={portalUrl} target="_blank">
          Manage My Subscriptions
        </s-button>
      )}
    </s-stack>
  );
}
