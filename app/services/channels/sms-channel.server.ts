/**
 * SMS Notification Channel (stub)
 *
 * Placeholder for future SMS integration (Twilio, etc.)
 */

export async function sendSmsNotification(
  shop: string,
  eventType: string,
  recipientPhone: string,
  variables: Record<string, any>
): Promise<{ success: boolean; error?: string }> {
  console.log(`[SMS] Channel not configured. Event: ${eventType}, Shop: ${shop}`);
  return { success: false, error: "SMS channel not configured" };
}
