import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";

export async function action({ request }) {
  try {
    const { admin, session } = await authenticate.admin(request);
    return json({ valid: true, shop: session.shop });
  } catch (error) {
    return json({ valid: false }, { status: 401 });
  }
}