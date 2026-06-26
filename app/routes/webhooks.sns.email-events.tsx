/**
 * AWS SNS Webhook for SES Email Events
 * Receives delivery, bounce, and complaint notifications
 */

import { json } from "@remix-run/node";
import type { ActionFunctionArgs } from "@remix-run/node";
import { db } from "../db.server";
import { emailLogsTable, scheduledJobsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const body = await request.text();

    // Handle plain text test notifications (AWS sends these after confirmation)
    if (!body.startsWith('{')) {
      console.log("📬 SNS Test Notification:", body);
      return json({ message: "Test notification received" }, { status: 200 });
    }

    const data = JSON.parse(body);

    // Handle SNS subscription confirmation
    if (data.Type === "SubscriptionConfirmation") {
      console.log("📬 SNS Subscription Confirmation:", data.SubscribeURL);

      // Auto-confirm subscription
      if (data.SubscribeURL) {
        await fetch(data.SubscribeURL);
        console.log("✅ SNS Subscription confirmed");
      }

      return json({ message: "Subscription confirmed" }, { status: 200 });
    }

    // Handle SNS notifications
    if (data.Type === "Notification") {
      const message = JSON.parse(data.Message);

      console.log("📧 SES Event Received:", {
        eventType: message.eventType,
        messageId: message.mail?.messageId,
        destination: message.mail?.destination,
      });

      // Update email log based on event type
      const messageId = message.mail?.messageId;

      if (!messageId) {
        console.error("❌ No messageId in SNS notification");
        return json({ error: "Missing messageId" }, { status: 400 });
      }

      // Handle different event types
      switch (message.eventType) {
        case "Delivery":
          // Update email_logs table
          await db
            .update(emailLogsTable)
            .set({
              status: "delivered",
              delivered_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(emailLogsTable.ses_message_id, messageId));

          // Update scheduled_jobs table (for PAYG email jobs)
          await db
            .update(scheduledJobsTable)
            .set({
              email_delivered_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(scheduledJobsTable.email_message_id, messageId));

          console.log(`✅ Email delivered: ${messageId}`);
          break;

        case "Bounce":
          const bounceType = message.bounce?.bounceType; // "Permanent" or "Transient"
          const bounceSubType = message.bounce?.bounceSubType;

          // Update email_logs table
          await db
            .update(emailLogsTable)
            .set({
              status: "bounced",
              error_message: `Bounce: ${bounceType} - ${bounceSubType}`,
              bounced_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(emailLogsTable.ses_message_id, messageId));

          // Update scheduled_jobs table (for PAYG email jobs)
          await db
            .update(scheduledJobsTable)
            .set({
              email_bounced_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(scheduledJobsTable.email_message_id, messageId));

          console.log(`⚠️ Email bounced: ${messageId} (${bounceType})`);
          break;

        case "Complaint":
          // Update email_logs table
          await db
            .update(emailLogsTable)
            .set({
              status: "complained",
              error_message: "Recipient marked as spam",
              complained_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(emailLogsTable.ses_message_id, messageId));

          // Update scheduled_jobs table (for PAYG email jobs)
          await db
            .update(scheduledJobsTable)
            .set({
              email_complained_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(scheduledJobsTable.email_message_id, messageId));

          console.log(`🚨 Email complaint: ${messageId}`);
          break;

        case "Send":
          // Email was sent (accepted by SES)
          console.log(`📤 Email sent: ${messageId}`);
          break;

        case "Open":
          // Email was opened (requires open tracking enabled)
          // Update email_logs table
          await db
            .update(emailLogsTable)
            .set({
              opened_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(emailLogsTable.ses_message_id, messageId));

          // Update scheduled_jobs table (for PAYG email jobs)
          await db
            .update(scheduledJobsTable)
            .set({
              email_opened_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(scheduledJobsTable.email_message_id, messageId));

          console.log(`👁️ Email opened: ${messageId}`);
          break;

        case "Click":
          // Link was clicked (requires click tracking enabled)
          // Update email_logs table
          await db
            .update(emailLogsTable)
            .set({
              clicked_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(emailLogsTable.ses_message_id, messageId));

          // Update scheduled_jobs table (for PAYG email jobs)
          await db
            .update(scheduledJobsTable)
            .set({
              email_clicked_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(scheduledJobsTable.email_message_id, messageId));

          console.log(`🖱️ Email link clicked: ${messageId}`);
          break;

        default:
          console.log(`ℹ️ Unhandled event type: ${message.eventType}`);
      }

      return json({ message: "Event processed" }, { status: 200 });
    }

    return json({ message: "Unknown SNS message type" }, { status: 400 });

  } catch (error) {
    console.error("❌ Error processing SNS webhook:", error);
    return json({ error: "Processing failed" }, { status: 500 });
  }
};
