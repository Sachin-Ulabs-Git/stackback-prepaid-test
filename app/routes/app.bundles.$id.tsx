import type { LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  
  // Preserve all query parameters in the redirect to maintain embedded context
  return redirect(`/app?${url.searchParams.toString()}`);
};

// This route only handles redirects, no component needed
export default function BundlesRedirect() {
  return null;
}