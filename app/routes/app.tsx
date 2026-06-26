import type { HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { Link, Outlet, useLoaderData, useRouteError, useNavigation } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { AppProvider } from "@shopify/shopify-app-remix/react";
import { NavMenu } from "@shopify/app-bridge-react";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import { useEffect } from "react";

import { authenticate } from "../shopify.server";

export const links = () => [{ rel: "stylesheet", href: polarisStyles }];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);

  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();
  const navigation = useNavigation();

  // Global loading state handler for all routes
  useEffect(() => {
    if (typeof shopify !== 'undefined') {
      // Show loading during navigation
      if (navigation.state === 'loading' || navigation.state === 'submitting') {
        shopify.loading(true);
      } else {
        shopify.loading(false);
      }
    }
  }, [navigation.state]);

  return (
    <AppProvider isEmbeddedApp apiKey={apiKey}>
      <NavMenu>
        <Link to="/app" rel="home">
          Home
        </Link>
        <Link to="/app/purchase-options">Manage Purchase Options</Link>
        <Link to="/app/purchase-contracts">Purchase Contracts</Link>
        <Link to="/app/one-time-orders">One-Time Orders</Link>
        <Link to="/app/orders">Orders</Link>
        <Link to="/app/payment-reminders">Payment Reminders</Link>
        <Link to="/app/customers">Customers</Link>
        <Link to="/app/email-template">Notification Templates</Link>
        <Link to="/app/portal-settings">Portal Settings</Link>
        <Link to="/app/landing-pages/templates">Landing Pages</Link>
        <Link to="/app/widgets">Widgets</Link>
        <Link to="/app/custom-checkout-adapt">Custom Checkout Adapt</Link>
        <Link to="/app/integrations">Integrations</Link>
        <Link to="/app/billing">Billing</Link>
        <Link to="/app/settings">Settings</Link>
      </NavMenu>
      <Outlet />
    </AppProvider>
  );
}

// Shopify needs Remix to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
