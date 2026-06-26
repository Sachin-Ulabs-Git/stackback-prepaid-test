// app/routes/customer.tsx
import { Outlet } from "@remix-run/react";
import { AppProvider } from "@shopify/polaris";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";

export const links = () => [{ rel: "stylesheet", href: polarisStyles }];

export default function CustomerLayout() {
  return (
    <AppProvider i18n={{}}>
      <div style={{ minHeight: "100vh", backgroundColor: "#f6f6f7" }}>
        <Outlet />
      </div>
    </AppProvider>
  );
}