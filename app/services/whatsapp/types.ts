/**
 * WhatsApp — shared types across adapters, dispatcher seam, and webhook parsing.
 *
 * Provider-agnostic. The Cloud API adapter is the only implementation in v1;
 * Wati/Interakt/Gupshup will implement the same `WhatsAppAdapter` interface.
 */

export type WhatsAppProvider = "cloud_api" | "wati" | "interakt" | "gupshup";

export type TemplateCategory = "MARKETING" | "UTILITY" | "AUTHENTICATION";
export type TemplateStatus = "APPROVED" | "PENDING" | "REJECTED" | "PAUSED" | "DISABLED";

export interface TemplateComponent {
  type: "HEADER" | "BODY" | "FOOTER" | "BUTTONS";
  format?: "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION";
  text?: string;
  example?: { header_text?: string[]; header_handle?: string[]; body_text?: string[][] };
  buttons?: Array<{
    type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER";
    text: string;
    url?: string;
    phone_number?: string;
  }>;
}

export interface RemoteTemplate {
  id: string;
  name: string;
  language: string;
  status: TemplateStatus;
  category: TemplateCategory;
  components: TemplateComponent[];
}

export interface TemplateSpec {
  name: string;
  language: string;
  category: TemplateCategory;
  components: TemplateComponent[];
}

export interface SendTemplateParams {
  to: string; // E.164 WITHOUT leading '+'
  templateName: string;
  language: string;
  bodyVariables?: string[];
  headerVariables?: string[];
  headerMedia?: { type: "image" | "video" | "document"; url: string };
  buttonVariables?: Array<{ index: number; value: string }>;
}

export interface SendResult {
  messageId: string;
  providerResponse: unknown;
}

export interface NormalizedWebhookEvent {
  type: "message" | "status" | "template_status_update" | "unknown";
  timestamp: Date;
  /** WABA id from the webhook envelope (entry[].id) — used to resolve the shop. */
  wabaId?: string;
  from?: string;
  text?: string;
  messageType?: string;
  messageId?: string;
  status?: "sent" | "delivered" | "read" | "failed";
  errorCode?: number;
  errorMessage?: string;
  templateId?: string;
  templateName?: string;
  templateLanguage?: string;
  templateStatus?: TemplateStatus;
  raw: unknown;
}

export interface WhatsAppAdapter {
  sendTemplate(p: SendTemplateParams): Promise<SendResult>;
  sendSession(p: { to: string; text: string }): Promise<SendResult>;
  listTemplates?(): Promise<RemoteTemplate[]>;
  submitTemplate?(spec: TemplateSpec): Promise<{ id: string; status: TemplateStatus }>;
  getTemplateStatus?(name: string, language: string): Promise<TemplateStatus | null>;
  parseWebhook(payload: unknown): NormalizedWebhookEvent[];
  verifyWebhookSignature?(rawBody: string, signature: string): boolean;
}
