import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {useState, useEffect} from 'preact/hooks';

export default async () => {
  render(<SubscriptionsBlock />, document.body);
};

// Change to 'https://app.stackback.ai' for production
const APP_URL = 'https://app.stackback.ai';

function SubscriptionsBlock() {
  const [subscriptions, setSubscriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [shopDomain, setShopDomain] = useState('');
  const [hide, setHide] = useState(false);
  const [activeTab, setActiveTab] = useState('subscriptions');

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSubscriptions();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  const fetchSubscriptions = async () => {
    try {
      setLoading(true);
      setError(null);

      const sessionToken = await shopify.sessionToken.get();

      const payload = JSON.parse(atob(sessionToken.split('.')[1]));
      const dest = payload.dest || '';
      const shop = dest.includes('://') ? new URL(dest).host : dest;
      if (shop) setShopDomain(shop);

      const fetchUrl = `${APP_URL}/app_proxy/api/customer-subscriptions?token=${sessionToken}`;
      console.log('[stackback-summary] Fetching:', fetchUrl);
      const response = await fetch(fetchUrl, {
        method: 'GET',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();

      if (data.success) {
        setSubscriptions(data.subscriptions || []);
        if (data.shop) setShopDomain(data.shop);
        if (!data.subscriptions || data.subscriptions.length === 0) {
          setHide(true);
        }
      } else {
        throw new Error(data.error || 'Failed to fetch subscriptions');
      }
    } catch (err) {
      console.error('Error fetching subscriptions:', err);
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateString) => {
    if (!dateString || dateString === 'TBD') return 'TBD';
    try {
      return new Date(dateString).toLocaleDateString();
    } catch {
      return 'TBD';
    }
  };

  const getStatusTone = (status) => {
    const s = status.toLowerCase();
    if (s === 'cancelled') return 'critical';
    if (s === 'paused') return 'neutral';
    return 'auto';
  };

  const getStatusLabel = (status) => {
    const s = status.toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  if (hide && !error) return null;

  const portalUrl = shopDomain ? `https://${shopDomain}/apps/stackback-portal` : '';

  const subs = subscriptions.filter(s => s.type === 'subscription');
  const bundles = subscriptions.filter(s => s.type === 'bundle');
  const hasBoth = subs.length > 0 && bundles.length > 0;
  const activeList = hasBoth ? (activeTab === 'subscriptions' ? subs : bundles) : subscriptions;
  const heading = hasBoth
    ? (activeTab === 'subscriptions' ? 'Your Subscriptions' : 'Your Bundles')
    : (bundles.length > 0 && subs.length === 0 ? 'Your Bundles' : 'Your Subscriptions');

  return (
    <s-section heading={heading}>
      {portalUrl && (
        <s-button slot="primary-action" href={portalUrl} target="_blank">
          Manage
        </s-button>
      )}

      {loading && (
        <s-stack direction="block" gap="base">
          <s-spinner />
        </s-stack>
      )}

      {error && (
        <s-banner tone="critical" heading={`Unable to load subscriptions: ${error}`}></s-banner>
      )}

      {!loading && !error && subscriptions.length > 0 && (
        <s-stack direction="block" gap="base">
          {hasBoth && (
            <s-stack direction="inline" gap="small">
              <s-button
                variant={activeTab === 'subscriptions' ? 'secondary' : 'plain'}
                onClick={() => setActiveTab('subscriptions')}
              >
                Subscriptions ({subs.length})
              </s-button>
              <s-button
                variant={activeTab === 'bundles' ? 'secondary' : 'plain'}
                onClick={() => setActiveTab('bundles')}
              >
                Bundles ({bundles.length})
              </s-button>
            </s-stack>
          )}

          <s-text type="small" color="subdued">
            {activeList.length} {activeTab === 'bundles' && hasBoth ? 'bundle' : 'subscription'}{activeList.length !== 1 ? 's' : ''}
          </s-text>

          {activeList.slice(0, 5).map((subscription, index) => (
            <s-stack direction="block" gap="small" key={`${subscription.type}-${subscription.id}`}>
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-text type="strong">
                  {subscription.productTitle || 'Subscription'}
                </s-text>
                <s-badge tone={getStatusTone(subscription.planStatus)}>
                  {getStatusLabel(subscription.planStatus)}
                </s-badge>
              </s-stack>
              <s-text type="small" color="subdued">
                Order #{subscription.parentOrderId}
                {subscription.nextDeliveryDate && subscription.nextDeliveryDate !== 'TBD'
                  ? ` · Next: ${formatDate(subscription.nextDeliveryDate)}`
                  : ''}
                {subscription.orderStats
                  ? ` · ${subscription.orderStats.completed}/${subscription.orderStats.total} deliveries`
                  : ''}
              </s-text>
              {index < Math.min(activeList.length, 5) - 1 && <s-divider />}
            </s-stack>
          ))}

          {activeList.length > 5 && (
            <s-text type="small" color="subdued">
              +{activeList.length - 5} more {activeTab === 'bundles' && hasBoth ? 'bundle' : 'subscription'}{activeList.length - 5 !== 1 ? 's' : ''}
            </s-text>
          )}

          {portalUrl && (
            <>
              <s-divider />
              <s-stack direction="inline" justifyContent="center">
                <s-button variant="secondary" href={portalUrl} target="_blank">
                  View All {activeTab === 'bundles' && hasBoth ? 'Bundles' : 'Subscriptions'}
                </s-button>
              </s-stack>
            </>
          )}
        </s-stack>
      )}
    </s-section>
  );
}
