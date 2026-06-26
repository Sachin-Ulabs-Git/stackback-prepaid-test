/**
 * Email service using AWS SES with database-driven templates
 */

import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";
import Handlebars from "handlebars";
import { db } from "../db.server";
import { emailTemplatesTable, emailLogsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { getActiveEmailTemplate } from "./email-templates.server";

// Register Handlebars helpers for conditional logic
Handlebars.registerHelper("eq", (a, b) => a === b);
Handlebars.registerHelper("gt", (a, b) => a > b);
Handlebars.registerHelper("lt", (a, b) => a < b);
Handlebars.registerHelper("gte", (a, b) => a >= b);
Handlebars.registerHelper("lte", (a, b) => a <= b);
Handlebars.registerHelper("ne", (a, b) => a !== b);
Handlebars.registerHelper("and", (a, b) => a && b);
Handlebars.registerHelper("or", (a, b) => a || b);
Handlebars.registerHelper("not", (a) => !a);
Handlebars.registerHelper("formatCurrency", (amount, currency) => {
  return `${currency} ${Number(amount).toFixed(2)}`;
});
Handlebars.registerHelper("formatDate", (dateStr) => {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
});

// Initialize AWS SES Client
const sesClient = new SESClient({
  region: process.env.AWS_SES_REGION || "ap-south-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
  },
});

interface EmailVariables {
  [key: string]: string | number | boolean | null | undefined | EmailVariables | EmailVariables[];
}

interface SendEmailParams {
  shop: string;
  templateType: string;
  recipientEmail: string;
  variables: EmailVariables;
}

/**
 * Template variable rendering engine using Handlebars
 * Supports: {{variable}}, {{#each}}, {{#if}}, helpers like {{#if (gt value 0)}}
 */
function renderTemplate(template: string, variables: EmailVariables): string {
  try {
    const compiled = Handlebars.compile(template);
    return compiled(variables);
  } catch (error) {
    console.error("Template rendering error:", error);
    return template;
  }
}

/**
 * Log email send attempt
 */
async function logEmail(params: {
  shop: string;
  templateId?: number;
  templateType: string;
  recipientEmail: string;
  subject: string;
  status: "sent" | "failed" | "bounced" | "complained";
  sesMessageId?: string;
  errorMessage?: string;
  metadata?: any;
}) {
  await db.insert(emailLogsTable).values({
    shop: params.shop,
    template_id: params.templateId,
    template_type: params.templateType,
    recipient_email: params.recipientEmail,
    subject: params.subject,
    status: params.status,
    ses_message_id: params.sesMessageId,
    error_message: params.errorMessage,
    metadata: params.metadata,
  });
}

/**
 * Send email using AWS SES with database template
 */
export async function sendTemplatedEmail(params: SendEmailParams) {
  const { shop, templateType, recipientEmail, variables } = params;

  try {
    // Resolve the effective template (shop override > global) — one resolver.
    const template = await getActiveEmailTemplate(templateType, shop);

    if (!template) {
      console.error(`❌ No template found for type: ${templateType}`);
      await logEmail({
        shop,
        templateType,
        recipientEmail,
        subject: `No template: ${templateType}`,
        status: "failed",
        errorMessage: `Template not found: ${templateType}`,
        metadata: { variables },
      });
      return {
        success: false,
        error: `Template not found: ${templateType}`,
      };
    }

    // Render template with variables
    const subject = renderTemplate(template.subject, variables);
    const htmlContent = renderTemplate(template.html_content, variables);
    const textContent = renderTemplate(template.text_content, variables);

    console.log('📧 Sending Email via AWS SES:', {
      shop,
      templateType,
      templateId: template.id,
      recipient: recipientEmail,
      subject,
    });

    // Configure FROM email
    const fromEmail = process.env.AWS_SES_FROM_EMAIL || 'send@stackback.ai';

    // Send email via AWS SES
    const command = new SendEmailCommand({
      Source: fromEmail,
      Destination: {
        ToAddresses: [recipientEmail],
      },
      Message: {
        Subject: {
          Data: subject,
          Charset: "UTF-8",
        },
        Body: {
          Html: {
            Data: htmlContent,
            Charset: "UTF-8",
          },
          Text: {
            Data: textContent,
            Charset: "UTF-8",
          },
        },
      },
      // ✅ Add configuration set for delivery tracking
      ConfigurationSetName: process.env.AWS_SES_CONFIG_SET || undefined,
    });

    const response = await sesClient.send(command);

    console.log('✅ Email sent successfully via SES:', {
      messageId: response.MessageId,
      templateType,
    });

    // Log successful send
    await logEmail({
      shop,
      templateId: template.id,
      templateType,
      recipientEmail,
      subject,
      status: "sent",
      sesMessageId: response.MessageId,
      metadata: { variables },
    });

    return {
      success: true,
      messageId: response.MessageId,
      templateId: template.id,
    };

  } catch (error: any) {
    console.error('❌ Failed to send email via SES:', error);

    // Log failed send
    await logEmail({
      shop,
      templateType,
      recipientEmail,
      subject: `Failed: ${templateType}`,
      status: "failed",
      errorMessage: error.message,
      metadata: { variables },
    });

    return {
      success: false,
      error: error.message,
    };
  }
}

/**
 * Send test email (for template preview/testing)
 */
export async function sendTestEmail(params: {
  shop: string;
  templateId: number;
  recipientEmail: string;
  sampleVariables: EmailVariables;
}) {
  try {
    const [base] = await db
      .select()
      .from(emailTemplatesTable)
      .where(eq(emailTemplatesTable.id, params.templateId))
      .limit(1);

    if (!base) {
      return {
        success: false,
        error: "Template not found",
      };
    }

    // Reflect the shop's effective template (override > global), not a stale row.
    const template = (await getActiveEmailTemplate(base.template_type, params.shop)) ?? base;

    // Render with sample data
    const subject = renderTemplate(template.subject, params.sampleVariables);
    const htmlContent = renderTemplate(template.html_content, params.sampleVariables);
    const textContent = renderTemplate(template.text_content, params.sampleVariables);

    const fromEmail = process.env.AWS_SES_FROM_EMAIL || 'send@stackback.ai';

    const command = new SendEmailCommand({
      Source: fromEmail,
      Destination: {
        ToAddresses: [params.recipientEmail],
      },
      Message: {
        Subject: {
          Data: `[TEST] ${subject}`,
          Charset: "UTF-8",
        },
        Body: {
          Html: {
            Data: htmlContent,
            Charset: "UTF-8",
          },
          Text: {
            Data: textContent,
            Charset: "UTF-8",
          },
        },
      },
    });

    const response = await sesClient.send(command);

    console.log('✅ Test email sent:', response.MessageId);

    return {
      success: true,
      messageId: response.MessageId,
    };

  } catch (error: any) {
    console.error('❌ Failed to send test email:', error);
    return {
      success: false,
      error: error.message,
    };
  }
}

/**
 * Preview rendered template without sending
 */
export async function previewTemplate(params: {
  templateId: number;
  shop: string;
  sampleVariables: EmailVariables;
}) {
  try {
    const [base] = await db
      .select()
      .from(emailTemplatesTable)
      .where(eq(emailTemplatesTable.id, params.templateId))
      .limit(1);

    if (!base) {
      return {
        success: false,
        error: "Template not found",
      };
    }

    // Reflect the shop's effective template (override > global).
    const template = (await getActiveEmailTemplate(base.template_type, params.shop)) ?? base;

    return {
      success: true,
      preview: {
        subject: renderTemplate(template.subject, params.sampleVariables),
        html: renderTemplate(template.html_content, params.sampleVariables),
        text: renderTemplate(template.text_content, params.sampleVariables),
      },
    };

  } catch (error: any) {
    return {
      success: false,
      error: error.message,
    };
  }
}
