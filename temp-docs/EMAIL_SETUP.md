# Email Notifications Setup

This guide explains how to set up email notifications for order status changes in your subscription app.

## Features

The email notification system sends automated emails to customers when:

- **Order Confirmed**: When an order is processed and confirmed (status changes to 1)
- **Order Rescheduled**: When delivery date is changed
- **Order Shipped**: When order is marked as shipped (status 2) - *Ready for integration*
- **Order Delivered**: When order is marked as delivered (status 3) - *Ready for integration*

## Quick Setup

### 1. Choose an Email Service

We recommend **Resend** for its simplicity and reliability:

#### Option A: Resend (Recommended)
1. Sign up at [resend.com](https://resend.com)
2. Get your API key from the dashboard
3. Add environment variables to your `.env` file:

```env
RESEND_API_KEY=re_your_api_key_here
FROM_EMAIL=noreply@yourdomain.com
SHOPIFY_APP_URL=https://your-app-domain.com
```

#### Option B: Other Email Services
You can easily integrate other services by modifying `app/services/email.server.ts`:

- **SendGrid**: Replace the fetch call with SendGrid API
- **Mailgun**: Use Mailgun's API endpoint
- **AWS SES**: Use AWS SDK for SES
- **Nodemailer**: For SMTP-based services

### 2. Enable Email Notifications

Currently, the system is set up to log emails to the console. To enable actual email sending:

1. Open `app/services/email.server.ts`
2. Uncomment the email service code (around line 140-160)
3. Replace the mock response with actual API calls

```javascript
// Uncomment this section and remove the mock response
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
  throw new Error(`Email service error: ${response.statusText}`);
}

const result = await response.json();
```

### 3. Customize Email Templates

Email templates are located in `app/services/email.server.ts`. You can customize:

- **Subject lines**: Update the `subject` property
- **HTML content**: Modify the `html` property for rich emails
- **Text content**: Update the `text` property for plain text fallback
- **Styling**: Add your brand colors, logos, and styling

### 4. Test Email Notifications

To test the email system:

1. Create a test subscription
2. Process an order (Push to Shopify)
3. Check the console logs for email notifications
4. Once enabled, check if emails are received

## Email Triggers

### Currently Integrated

✅ **Order Confirmation**
- Triggered when: Order status changes to 1 (completed)
- Location: `app/utils/scheduler.ts` line 605-623
- Template: `order_confirmed`

✅ **Order Reschedule**
- Triggered when: Delivery date is changed
- Location: `app/routes/app.subscribe-order.$id.tsx` line 834-854
- Template: `order_rescheduled`

### Ready for Integration

⚪ **Order Shipped** (Status 2)
- Template: `order_shipped` (ready)
- Integration needed: Add trigger when status changes to 2

⚪ **Order Delivered** (Status 3)
- Template: `order_delivered` (ready)
- Integration needed: Add trigger when status changes to 3

## Customer Email Sources

The system automatically finds customer emails from:
1. `subscription.customer_email`
2. `subscription.email`
3. `subscription.shipping_address_email`

## Troubleshooting

### Emails Not Sending
1. Check environment variables are set correctly
2. Verify API key is valid
3. Check console logs for error messages
4. Ensure email service is uncommented in `email.server.ts`

### Customer Not Receiving Emails
1. Check if customer email exists in subscription data
2. Verify email addresses are valid
3. Check spam/junk folders
4. Test with a known working email address

### Template Issues
1. Check template syntax in `email.server.ts`
2. Verify all variables are being passed correctly
3. Test with simple text template first

## Security Notes

- Never commit API keys to your repository
- Use environment variables for all secrets
- Consider using a dedicated sending domain
- Implement rate limiting for production use

## Next Steps

1. Set up your email service account
2. Add environment variables
3. Enable email sending in `email.server.ts`
4. Test with a real subscription
5. Customize templates to match your brand
6. Consider adding more status change triggers (shipped, delivered)

For additional email status changes, follow the pattern used in the existing implementations and add triggers in the appropriate locations where order status is updated.