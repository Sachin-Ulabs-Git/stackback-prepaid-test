/**
 * WhatsApp Cloud API adapter (Meta Graph API).
 *
 * One instance is per-shop (each merchant sends from their own WABA). The
 * app-level webhook route constructs a throwaway instance only to verify the
 * signature with our app secret and parse the payload.
 *
 * Graph API version is pinned — never use unversioned URLs.
 */

import crypto from "node:crypto";
import type {
  NormalizedWebhookEvent,
  RemoteTemplate,
  SendResult,
  SendTemplateParams,
  TemplateSpec,
  TemplateStatus,
  WhatsAppAdapter,
} from "../types";

const GRAPH_VERSION = "v21.0";

export interface CloudApiCreds {
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  appSecret?: string; // app-level secret; used only for webhook signature verification
  apiVersion?: string;
}

export class WhatsAppCloudApiError extends Error {
  constructor(
    public code: number,
    public subcode: number | undefined,
    public fbtraceId: string | undefined,
    message: string,
    public raw: unknown,
  ) {
    super(message);
    this.name = "WhatsAppCloudApiError";
  }

  /** Transient — safe for BullMQ to retry. Rate limits, transient upstream, 5xx. */
  get isRetryable(): boolean {
    return [4, 80007, 130429, 131056].includes(this.code) || this.code >= 500;
  }

  /** Permanent — do not retry (bad number, re-engagement window, etc.). */
  get isTerminal(): boolean {
    return [131026, 131047, 131051, 132000].includes(this.code);
  }
}

export class CloudApiAdapter implements WhatsAppAdapter {
  private graphBase: string;

  constructor(private creds: CloudApiCreds) {
    this.graphBase = `https://graph.facebook.com/${creds.apiVersion ?? GRAPH_VERSION}`;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.graphBase}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.creds.accessToken}`,
        "Content-Type": "application/json",
        ...((init?.headers as Record<string, string>) ?? {}),
      },
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      const err = data?.error ?? {};
      throw new WhatsAppCloudApiError(
        err.code ?? res.status,
        err.error_subcode,
        err.fbtrace_id,
        err.message ?? `HTTP ${res.status}`,
        data,
      );
    }
    return data as T;
  }

  async sendTemplate(p: SendTemplateParams): Promise<SendResult> {
    const components: any[] = [];
    if (p.headerMedia) {
      components.push({
        type: "header",
        parameters: [{ type: p.headerMedia.type, [p.headerMedia.type]: { link: p.headerMedia.url } }],
      });
    } else if (p.headerVariables?.length) {
      components.push({
        type: "header",
        parameters: p.headerVariables.map((v) => ({ type: "text", text: v })),
      });
    }
    if (p.bodyVariables?.length) {
      components.push({
        type: "body",
        parameters: p.bodyVariables.map((v) => ({ type: "text", text: v })),
      });
    }
    if (p.buttonVariables?.length) {
      for (const b of p.buttonVariables) {
        components.push({
          type: "button",
          sub_type: "url",
          index: String(b.index),
          parameters: [{ type: "text", text: b.value }],
        });
      }
    }

    const data = await this.request<{ messages: Array<{ id: string }> }>(
      `/${this.creds.phoneNumberId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: p.to,
          type: "template",
          template: {
            name: p.templateName,
            language: { code: p.language },
            ...(components.length ? { components } : {}),
          },
        }),
      },
    );
    return { messageId: data.messages[0].id, providerResponse: data };
  }

  async sendSession({ to, text }: { to: string; text: string }): Promise<SendResult> {
    const data = await this.request<{ messages: Array<{ id: string }> }>(
      `/${this.creds.phoneNumberId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body: text, preview_url: false },
        }),
      },
    );
    return { messageId: data.messages[0].id, providerResponse: data };
  }

  async listTemplates(): Promise<RemoteTemplate[]> {
    const out: RemoteTemplate[] = [];
    let path: string | null = `/${this.creds.wabaId}/message_templates?limit=100&fields=id,name,language,status,category,components`;
    while (path) {
      const res: { data: any[]; paging?: { next?: string } } = await this.request(path);
      for (const t of res.data) {
        out.push({
          id: t.id,
          name: t.name,
          language: t.language,
          status: t.status,
          category: t.category,
          components: t.components ?? [],
        });
      }
      if (!res.paging?.next) break;
      const u = new URL(res.paging.next);
      path = u.pathname + u.search;
    }
    return out;
  }

  async submitTemplate(spec: TemplateSpec) {
    return this.request<{ id: string; status: TemplateStatus }>(
      `/${this.creds.wabaId}/message_templates`,
      {
        method: "POST",
        body: JSON.stringify({
          name: spec.name,
          language: spec.language,
          category: spec.category,
          components: spec.components,
        }),
      },
    );
  }

  async getTemplateStatus(name: string, language: string): Promise<TemplateStatus | null> {
    const data = await this.request<{
      data: Array<{ name: string; language: string; status: TemplateStatus }>;
    }>(`/${this.creds.wabaId}/message_templates?name=${encodeURIComponent(name)}&fields=name,language,status`);
    return data.data.find((t) => t.name === name && t.language === language)?.status ?? null;
  }

  async verifyConnection() {
    const data = await this.request<{ display_phone_number: string; verified_name?: string }>(
      `/${this.creds.phoneNumberId}?fields=display_phone_number,verified_name`,
    );
    return {
      displayName: data.verified_name ?? data.display_phone_number,
      phoneNumber: data.display_phone_number,
    };
  }

  /** HMAC-SHA256 of the raw body with the app secret, constant-time compared. */
  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    if (!this.creds.appSecret) return false;
    const sig = signature.startsWith("sha256=") ? signature.slice(7) : signature;
    const expected = crypto
      .createHmac("sha256", this.creds.appSecret)
      .update(rawBody, "utf8")
      .digest("hex");
    try {
      return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"));
    } catch {
      return false;
    }
  }

  parseWebhook(payload: any): NormalizedWebhookEvent[] {
    const events: NormalizedWebhookEvent[] = [];
    if (payload?.object !== "whatsapp_business_account") return events;
    for (const entry of payload.entry ?? []) {
      const wabaId = entry?.id as string | undefined;
      for (const change of entry.changes ?? []) {
        const { field, value } = change;
        if (field === "messages") {
          for (const msg of value.messages ?? []) {
            events.push({
              type: "message",
              timestamp: new Date(Number(msg.timestamp) * 1000),
              wabaId,
              from: msg.from,
              messageType: msg.type,
              text: msg.text?.body ?? msg.button?.text ?? msg.interactive?.button_reply?.title,
              messageId: msg.id,
              raw: msg,
            });
          }
          for (const st of value.statuses ?? []) {
            events.push({
              type: "status",
              timestamp: new Date(Number(st.timestamp) * 1000),
              wabaId,
              messageId: st.id,
              status: st.status,
              errorCode: st.errors?.[0]?.code,
              errorMessage: st.errors?.[0]?.message ?? st.errors?.[0]?.title,
              raw: st,
            });
          }
        } else if (field === "message_template_status_update") {
          events.push({
            type: "template_status_update",
            timestamp: new Date(Number(entry.time ?? 0) * 1000),
            wabaId,
            templateId: value.message_template_id,
            templateName: value.message_template_name,
            templateLanguage: value.message_template_language,
            templateStatus: value.event,
            raw: value,
          });
        } else {
          events.push({ type: "unknown", timestamp: new Date(Number(entry.time ?? 0) * 1000), wabaId, raw: change });
        }
      }
    }
    return events;
  }
}
