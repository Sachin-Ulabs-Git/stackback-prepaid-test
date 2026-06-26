import * as crypto from "crypto";

/**
 * Verify Shopify webhook HMAC signature for security
 * Required for all compliance webhooks
 */
export function verifyWebhookSignature(
  rawBody: string, 
  signature: string | null, 
  secret: string
): boolean {
  if (!signature) {
    console.error("❌ No webhook signature provided");
    return false;
  }

  try {
    // Remove 'sha256=' prefix if present
    const cleanSignature = signature.replace(/^sha256=/, '');
    
    // Calculate expected signature - Shopify uses base64 encoding
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('base64');

    // Compare signatures using timing-safe comparison
    // Ensure both buffers have the same length to avoid "Input buffers must have the same byte length" error
    if (cleanSignature.length !== expectedSignature.length) {
      console.error("❌ Signature length mismatch:", {
        received: cleanSignature.length,
        expected: expectedSignature.length,
        receivedSig: cleanSignature.substring(0, 16) + '...',
        expectedSig: expectedSignature.substring(0, 16) + '...'
      });
      return false;
    }

    const isValid = crypto.timingSafeEqual(
      Buffer.from(cleanSignature, 'base64'),
      Buffer.from(expectedSignature, 'base64')
    );

    if (!isValid) {
      console.error("❌ Webhook signature verification failed");
    }

    return isValid;
  } catch (error) {
    console.error("❌ Error verifying webhook signature:", error);
    return false;
  }
}

/**
 * Parse webhook request body and verify signature
 */
export async function parseAndVerifyWebhook(request: Request) {
  // Get raw body as text for signature verification
  const rawBody = await request.text();
  
  // Get signature from headers (v4.2.0+ sends `shopify-*`; older Shopify still sends `x-shopify-*`)
  const signature = request.headers.get('shopify-hmac-sha256') ?? request.headers.get('x-shopify-hmac-sha256');
  
  // Verify signature
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET || process.env.SHOPIFY_API_SECRET || '';
  const isValid = verifyWebhookSignature(rawBody, signature, secret);
  
  if (!isValid) {
    throw new Error('Invalid webhook signature');
  }

  // Parse JSON payload
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (error) {
    throw new Error('Invalid JSON payload');
  }

  return {
    payload,
    signature,
    isValid: true
  };
}