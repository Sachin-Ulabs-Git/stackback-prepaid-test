/**
 * Email notification service for order status changes
 */

interface EmailTemplate {
  subject: string;
  html: string;
  text: string;
}

interface OrderEmailData {
  customerEmail: string;
  customerName: string;
  orderNumber: string;
  productTitle: string;
  orderDate: string;
  newStatus: string;
  shopName: string;
  orderUrl?: string;
}

/**
 * Email templates for different order status changes
 */
const EMAIL_TEMPLATES = {
  order_confirmed: (data: OrderEmailData): EmailTemplate => ({
    subject: `Order Confirmed - ${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2563eb;">Order Confirmed! 🎉</h2>
        <p>Hi ${data.customerName},</p>
        <p>Great news! Your subscription order has been confirmed and is being prepared for delivery.</p>

        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="margin-top: 0;">Order Details:</h3>
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Product:</strong> ${data.productTitle}</p>
          <p><strong>Scheduled Date:</strong> ${data.orderDate}</p>
          <p><strong>Status:</strong> ${data.newStatus}</p>
        </div>

        <p>You'll receive another notification when your order ships!</p>
        <p>Thank you for choosing ${data.shopName}!</p>

        ${data.orderUrl ? `<p><a href="${data.orderUrl}" style="color: #2563eb;">View Order Details</a></p>` : ''}
      </div>
    `,
    text: `
      Order Confirmed - ${data.orderNumber}

      Hi ${data.customerName},

      Your subscription order has been confirmed!

      Order Details:
      - Order Number: ${data.orderNumber}
      - Product: ${data.productTitle}
      - Scheduled Date: ${data.orderDate}
      - Status: ${data.newStatus}

      Thank you for choosing ${data.shopName}!
      ${data.orderUrl ? `View Order: ${data.orderUrl}` : ''}
    `
  }),

  order_shipped: (data: OrderEmailData): EmailTemplate => ({
    subject: `Order Shipped - ${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #059669;">Order Shipped! 📦</h2>
        <p>Hi ${data.customerName},</p>
        <p>Your order is on its way! Your subscription delivery has been shipped and should arrive soon.</p>

        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="margin-top: 0;">Shipment Details:</h3>
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Product:</strong> ${data.productTitle}</p>
          <p><strong>Ship Date:</strong> ${data.orderDate}</p>
        </div>

        <p>Your package is en route and will be delivered according to your subscription schedule.</p>
        <p>Thank you for your continued subscription with ${data.shopName}!</p>

        ${data.orderUrl ? `<p><a href="${data.orderUrl}" style="color: #059669;">Track Your Order</a></p>` : ''}
      </div>
    `,
    text: `
      Order Shipped - ${data.orderNumber}

      Hi ${data.customerName},

      Your order is on its way!

      Shipment Details:
      - Order Number: ${data.orderNumber}
      - Product: ${data.productTitle}
      - Ship Date: ${data.orderDate}

      Thank you for your continued subscription!
      ${data.orderUrl ? `Track Your Order: ${data.orderUrl}` : ''}
    `
  }),

  order_delivered: (data: OrderEmailData): EmailTemplate => ({
    subject: `Order Delivered - ${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #059669;">Order Delivered! ✅</h2>
        <p>Hi ${data.customerName},</p>
        <p>Great news! Your subscription order has been successfully delivered.</p>

        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="margin-top: 0;">Delivery Confirmation:</h3>
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Product:</strong> ${data.productTitle}</p>
          <p><strong>Delivered:</strong> ${data.orderDate}</p>
        </div>

        <p>We hope you enjoy your delivery! Your next subscription order will be processed according to your schedule.</p>
        <p>Thank you for being a valued subscriber of ${data.shopName}!</p>

        ${data.orderUrl ? `<p><a href="${data.orderUrl}" style="color: #059669;">View Order Details</a></p>` : ''}
      </div>
    `,
    text: `
      Order Delivered - ${data.orderNumber}

      Hi ${data.customerName},

      Your subscription order has been delivered!

      Delivery Details:
      - Order Number: ${data.orderNumber}
      - Product: ${data.productTitle}
      - Delivered: ${data.orderDate}

      Thank you for being a valued subscriber!
      ${data.orderUrl ? `View Order: ${data.orderUrl}` : ''}
    `
  }),

  order_rescheduled: (data: OrderEmailData & { newDate: string }): EmailTemplate => ({
    subject: `Order Rescheduled - ${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #dc2626;">Order Rescheduled 📅</h2>
        <p>Hi ${data.customerName},</p>
        <p>Your subscription order has been rescheduled to a new delivery date.</p>

        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;">
          <h3 style="margin-top: 0;">Schedule Update:</h3>
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Product:</strong> ${data.productTitle}</p>
          <p><strong>Previous Date:</strong> ${data.orderDate}</p>
          <p><strong>New Date:</strong> ${(data as any).newDate}</p>
        </div>

        <p>Your order will now be processed on the new date. You'll receive confirmation when it's ready!</p>
        <p>Thank you for your understanding!</p>

        ${data.orderUrl ? `<p><a href="${data.orderUrl}" style="color: #dc2626;">View Updated Order</a></p>` : ''}
      </div>
    `,
    text: `
      Order Rescheduled - ${data.orderNumber}

      Hi ${data.customerName},

      Your subscription order has been rescheduled.

      Schedule Update:
      - Order Number: ${data.orderNumber}
      - Product: ${data.productTitle}
      - Previous Date: ${data.orderDate}
      - New Date: ${(data as any).newDate}

      Thank you for your understanding!
      ${data.orderUrl ? `View Order: ${data.orderUrl}` : ''}
    `
  }),

  subscription_cancelled: (data: OrderEmailData & { refundAmount?: string; refundCurrency?: string }): EmailTemplate => ({
    subject: `Subscription Cancelled - ${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #dc2626;">Subscription Cancelled ❌</h2>
        <p>Hi ${data.customerName},</p>
        <p>We're sorry to see you go! Your subscription has been successfully cancelled.</p>

        <div style="background: #fef2f2; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc2626;">
          <h3 style="margin-top: 0;">Cancellation Details:</h3>
          <p><strong>Subscription:</strong> ${data.orderNumber}</p>
          <p><strong>Product:</strong> ${data.productTitle}</p>
          <p><strong>Cancelled Date:</strong> ${data.orderDate}</p>
          <p><strong>Status:</strong> ${data.newStatus}</p>
          ${(data as any).refundAmount ? `<p><strong>Refund Amount:</strong> ${(data as any).refundCurrency || 'USD'} ${(data as any).refundAmount}</p>` : ''}
        </div>

        <div style="background: #f9fafb; padding: 15px; border-radius: 6px; margin: 20px 0;">
          <p style="margin: 0; font-size: 14px;"><strong>What happens next:</strong></p>
          <ul style="margin: 10px 0; padding-left: 20px; font-size: 14px;">
            <li>No future deliveries will be processed</li>
            <li>You will not be charged for any upcoming orders</li>
            <li>Any pending deliveries have been cancelled</li>
            ${(data as any).refundAmount ? '<li>Your refund will be processed within 3-5 business days</li>' : ''}
          </ul>
        </div>

        <p>If you change your mind, you can always create a new subscription at any time.</p>
        <p>Thank you for being a valued customer of ${data.shopName}!</p>

        ${data.orderUrl ? `<p><a href="${data.orderUrl}" style="color: #dc2626;">View Subscription Details</a></p>` : ''}
      </div>
    `,
    text: `
      Subscription Cancelled - ${data.orderNumber}

      Hi ${data.customerName},

      Your subscription has been successfully cancelled.

      Cancellation Details:
      - Subscription: ${data.orderNumber}
      - Product: ${data.productTitle}
      - Cancelled Date: ${data.orderDate}
      - Status: ${data.newStatus}
      ${(data as any).refundAmount ? `- Refund Amount: ${(data as any).refundCurrency || 'USD'} ${(data as any).refundAmount}` : ''}

      What happens next:
      - No future deliveries will be processed
      - You will not be charged for any upcoming orders
      - Any pending deliveries have been cancelled
      ${(data as any).refundAmount ? '- Your refund will be processed within 3-5 business days' : ''}

      Thank you for being a valued customer!
      ${data.orderUrl ? `View Details: ${data.orderUrl}` : ''}
    `
  })
};

/**
 * Send email notification for order status change
 * Now uses AWS SES with database-driven templates
 */
export async function sendOrderStatusEmail(
  statusType: keyof typeof EMAIL_TEMPLATES,
  emailData: OrderEmailData,
  extraData?: any
) {
  try {
    // Try to use new AWS SES system with database templates
    const { sendTemplatedEmail } = await import('./email-ses.server');

    // Map old email data to new variable format
    const variables = {
      customerEmail: emailData.customerEmail,
      customerName: emailData.customerName,
      orderNumber: emailData.orderNumber,
      productTitle: emailData.productTitle,
      orderDate: emailData.orderDate,
      newStatus: emailData.newStatus,
      shopName: emailData.shopName,
      orderUrl: emailData.orderUrl || '',
      ...extraData, // Include any extra data (newDate, refundAmount, etc.)
    };

    const result = await sendTemplatedEmail({
      shop: emailData.shopName, // You may want to pass actual shop domain instead
      templateType: statusType,
      recipientEmail: emailData.customerEmail,
      variables,
    });

    if (result.success) {
      console.log('✅ Email sent via AWS SES with database template');
      return {
        success: true,
        emailId: result.messageId,
        template: statusType
      };
    }

    // If new system fails, fallback to old Resend system
    console.log('⚠️ AWS SES failed, falling back to Resend');
    return await sendViaResend(statusType, emailData, extraData);

  } catch (error) {
    console.error('❌ Failed to send via AWS SES, falling back to Resend:', error);
    // Fallback to old Resend system
    return await sendViaResend(statusType, emailData, extraData);
  }
}

/**
 * Fallback to Resend API (legacy system)
 */
async function sendViaResend(
  statusType: keyof typeof EMAIL_TEMPLATES,
  emailData: OrderEmailData,
  extraData?: any
) {
  try {
    const apiKey = process.env.RESEND_API_KEY || 're_Nr26oNjY_K6FpDPHZTvi9QPnCictdwwJR';
    const fromEmail = process.env.FROM_EMAIL || 'send@stackback.ai';

    if (!apiKey) {
      console.log('📧 Email service not configured - skipping email notification');
      return { success: false, error: 'Email service not configured' };
    }

    // Generate email template
    const template = EMAIL_TEMPLATES[statusType]({ ...emailData, ...extraData });

    console.log('📧 Sending Email via Resend (Fallback):', {
      to: emailData.customerEmail,
      from: fromEmail,
      subject: template.subject,
      statusType,
      orderNumber: emailData.orderNumber
    });

    // Send email using Resend API
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [emailData.customerEmail],
        subject: template.subject,
        html: template.html,
        text: template.text,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Email service error: ${response.statusText} - ${errorText}`);
    }

    const result = await response.json();

    console.log('✅ Email notification sent via Resend');

    return {
      success: true,
      emailId: result.id,
      template: template.subject
    };

  } catch (error: any) {
    console.error('❌ Failed to send email via Resend:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Get customer email from subscription data
 */
export function getCustomerEmailFromSubscription(subscription: any): string | null {
  return subscription?.customerEmail ||
         subscription?.email ||
         null;
}

/**
 * Map order status codes to email types
 */
export function getEmailTypeFromStatus(status: number, isRescheduled: boolean = false): keyof typeof EMAIL_TEMPLATES | null {
  if (isRescheduled) return 'order_rescheduled';

  switch (status) {
    case 0: return null; // Pending - no email needed
    case 1: return 'order_confirmed'; // Confirmed/Processing
    case 2: return 'order_shipped'; // Shipped
    case 3: return 'order_delivered'; // Delivered
    default: return null;
  }
}