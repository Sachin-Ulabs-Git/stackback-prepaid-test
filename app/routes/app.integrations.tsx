import { Outlet } from "@remix-run/react";

/**
 * Integrations layout. The hub lives in app.integrations._index.tsx; each tool
 * is its own route at /app/integrations/{category}/{tool}
 * (e.g. app.integrations.whatsapp.cloud-api.tsx). This just nests them.
 */
export default function IntegrationsLayout() {
  return <Outlet />;
}
