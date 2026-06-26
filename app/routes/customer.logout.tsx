// Create file: app/routes/customer.logout.tsx

import { redirect } from "@remix-run/node";
import { getSession, destroySession } from "../session";

export async function loader({ request }) {
  const session = await getSession(request.headers.get("Cookie"));
  const shop = session.get("shop");

  console.log("🚪 Customer logging out from shop:", shop);

  // Destroy the session and redirect to login
  return redirect(`/customer/login${shop ? `?shop=${shop}` : ''}`, {
    headers: {
      "Set-Cookie": await destroySession(session),
    },
  });
}

export default function CustomerLogout() {
  // This component should never render since loader always redirects
  return null;
}