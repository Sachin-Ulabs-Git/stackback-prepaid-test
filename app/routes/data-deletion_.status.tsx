// Public Data Deletion status page — the page the Facebook Data Deletion
// Callback points users to (?code=<confirmation_code>). No Shopify auth.
// Stateless for now: echoes the code + generic status. See plan for the
// optional DB-backed tracking follow-up.

import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";

export const meta: MetaFunction = () => [{ title: "StackBack — Data Deletion Status" }];

export async function loader({ request }: LoaderFunctionArgs) {
  const code = new URL(request.url).searchParams.get("code");
  return json({ code });
}

const wrap: React.CSSProperties = {
  maxWidth: 680,
  margin: "0 auto",
  padding: "48px 24px",
  fontFamily: "Inter, system-ui, sans-serif",
  color: "#202223",
  lineHeight: 1.6,
};

export default function DataDeletionStatus() {
  const { code } = useLoaderData<typeof loader>();

  return (
    <main style={wrap}>
      <h1>Data Deletion Request Status</h1>
      {code ? (
        <p>
          Request <strong>{code}</strong> — received and processing. Your data will be deleted within
          30 days. Questions? Email <strong>privacy@stackback.ai</strong> with your confirmation code.
        </p>
      ) : (
        <p>
          No request specified. To request deletion of your data, see the{" "}
          <a href="https://stackback.ai/data-deletion">Data Deletion instructions</a> or email{" "}
          <strong>privacy@stackback.ai</strong>.
        </p>
      )}
    </main>
  );
}
