import type { LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { Form, useLoaderData, useNavigate } from "@remix-run/react";
import { useEffect } from "react";
import { AppProvider } from "@shopify/shopify-app-remix/react";

import { login, authenticate } from "../../shopify.server";

import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");

  // For embedded apps, handle authentication properly
  if (shop && url.searchParams.get("embedded") === "1") {
    try {
      // Try to authenticate the embedded request
      await authenticate.admin(request);
      // If successful, redirect to /app maintaining embedded context
      throw redirect(`/app?${url.searchParams.toString()}`);
    } catch (error) {
      // If authentication fails, return data for embedded initialization
      return { 
        showForm: false,
        isEmbedded: true,
        shop,
        apiKey: process.env.SHOPIFY_API_KEY || "",
        searchParams: url.searchParams.toString()
      };
    }
  }

  // For non-embedded or no shop parameter, show the form
  if (shop && !url.searchParams.get("embedded")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { 
    showForm: Boolean(login),
    isEmbedded: false,
    shop: null,
    apiKey: process.env.SHOPIFY_API_KEY || "",
    searchParams: ""
  };
};

function EmbeddedAppHandler({ shop, apiKey, searchParams }: { shop: string; apiKey: string; searchParams: string }) {
  const navigate = useNavigate();

  useEffect(() => {
    // Navigate to /app within the embedded context using App Bridge
    navigate(`/app?${searchParams}`, { replace: true });
  }, [navigate, searchParams]);

  return (
    <AppProvider isEmbeddedApp apiKey={apiKey}>
      <div className={styles.index}>
        <div className={styles.content}>
          <p>Initializing app...</p>
        </div>
      </div>
    </AppProvider>
  );
}

export default function App() {
  const { showForm, isEmbedded, shop, apiKey, searchParams } = useLoaderData<typeof loader>();

  // Handle embedded app initialization
  if (isEmbedded && shop) {
    return <EmbeddedAppHandler shop={shop} apiKey={apiKey} searchParams={searchParams} />;
  }

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>A short heading about [your app]</h1>
        <p className={styles.text}>
          A tagline about [your app] that describes your value proposition.
        </p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input className={styles.input} type="text" name="shop" />
              <span>e.g: my-shop-domain.myshopify.com</span>
            </label>
            <button className={styles.button} type="submit">
              Log in
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>Product feature</strong>. Some detail about your feature and
            its benefit to your customer.
          </li>
          <li>
            <strong>Product feature</strong>. Some detail about your feature and
            its benefit to your customer.
          </li>
          <li>
            <strong>Product feature</strong>. Some detail about your feature and
            its benefit to your customer.
          </li>
        </ul>
      </div>
    </div>
  );
}
