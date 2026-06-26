import { redirect } from "@remix-run/node";
import { getSession, destroySession } from "../admin-session";

export async function loader({ request }: { request: Request }) {
  const session = await getSession(request.headers.get("Cookie"));
  return redirect("/admin/login", {
    headers: {
      "Set-Cookie": await destroySession(session),
    },
  });
}

export default function AdminLogout() {
  // Loader always redirects; this never renders.
  return null;
}
