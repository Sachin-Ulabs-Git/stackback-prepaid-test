import { json, redirect, type LoaderFunctionArgs } from "@remix-run/node";
import { Outlet } from "@remix-run/react";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const url = new URL(request.url);
  const pathname = url.pathname;

  if (pathname === "/app/landing-pages" || pathname === "/app/landing-pages/") {
    return redirect("/app/landing-pages/templates");
  }

  return json({ shop: session.shop });
}

export default function LandingPagesLayout() {
  return <Outlet />;
}
