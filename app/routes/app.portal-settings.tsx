import { json, redirect, type LoaderFunctionArgs } from "@remix-run/node";
import { Outlet } from "@remix-run/react";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const url = new URL(request.url);
  const pathname = url.pathname;

  // Redirect base path to templates
  if (pathname === "/app/portal-settings" || pathname === "/app/portal-settings/") {
    return redirect("/app/portal-settings/templates");
  }

  return json({ shop: session.shop });
}

// Minimal layout - just passes through to child routes (no Page wrapper)
export default function PortalSettingsLayout() {
  return <Outlet />;
}
