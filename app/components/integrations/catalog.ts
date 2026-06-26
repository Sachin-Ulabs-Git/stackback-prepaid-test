/**
 * Integrations catalog — drives the hub at /app/integrations.
 * Each category groups tools (providers). Live tools link to their own route
 * (/app/integrations/{category}/{slug}); others render as "Coming soon".
 */

export type ToolStatus = "live" | "soon";

export interface ToolDef {
  slug: string;
  label: string;
  status: ToolStatus;
  to?: string; // present only for live tools
}

export interface CategoryDef {
  category: string;
  label: string;
  tools: ToolDef[];
}

export const INTEGRATION_CATEGORIES: CategoryDef[] = [
  {
    category: "whatsapp",
    label: "WhatsApp",
    tools: [
      { slug: "cloud-api", label: "WhatsApp Cloud API", status: "live", to: "/app/integrations/whatsapp/cloud-api" },
      { slug: "wati", label: "Wati", status: "soon" },
      { slug: "interakt", label: "Interakt", status: "soon" },
      { slug: "gupshup", label: "Gupshup", status: "soon" },
    ],
  },
  {
    category: "emails",
    label: "Emails",
    tools: [{ slug: "klaviyo", label: "Klaviyo", status: "soon" }],
  },
  {
    category: "tracking",
    label: "Tracking",
    tools: [{ slug: "meta", label: "Meta", status: "soon" }],
  },
];
