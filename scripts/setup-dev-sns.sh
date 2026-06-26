#!/bin/bash
# Setup development SNS topics for email tracking with ngrok

REGION="ap-south-1"
NGROK_URL="https://constantly-ruling-martin.ngrok-free.app"
WEBHOOK_ENDPOINT="${NGROK_URL}/webhooks/sns/email-events"

echo "📧 Setting up development SNS topics for email tracking..."
echo "🌐 Ngrok URL: $NGROK_URL"
echo "📍 Webhook: $WEBHOOK_ENDPOINT"
echo ""

# Create SNS topics
echo "Creating SNS topics..."

DELIVERY_TOPIC_ARN=$(aws sns create-topic \
  --name dev-ses-delivery \
  --region $REGION \
  --profile ses-admin \
  --output text)

BOUNCE_TOPIC_ARN=$(aws sns create-topic \
  --name dev-ses-bounce \
  --region $REGION \
  --profile ses-admin \
  --output text)

COMPLAINT_TOPIC_ARN=$(aws sns create-topic \
  --name dev-ses-complaint \
  --region $REGION \
  --profile ses-admin \
  --output text)

echo "✅ Topics created:"
echo "  - Delivery: $DELIVERY_TOPIC_ARN"
echo "  - Bounce: $BOUNCE_TOPIC_ARN"
echo "  - Complaint: $COMPLAINT_TOPIC_ARN"
echo ""

# Subscribe webhook to topics
echo "Subscribing webhook to topics..."

aws sns subscribe \
  --topic-arn $DELIVERY_TOPIC_ARN \
  --protocol https \
  --notification-endpoint $WEBHOOK_ENDPOINT \
  --region $REGION \
  --profile ses-admin

aws sns subscribe \
  --topic-arn $BOUNCE_TOPIC_ARN \
  --protocol https \
  --notification-endpoint $WEBHOOK_ENDPOINT \
  --region $REGION \
  --profile ses-admin

aws sns subscribe \
  --topic-arn $COMPLAINT_TOPIC_ARN \
  --protocol https \
  --notification-endpoint $WEBHOOK_ENDPOINT \
  --region $REGION \
  --profile ses-admin

echo "✅ Webhook subscribed to all topics"
echo ""

# Create SES event destinations
echo "Creating SES event destinations..."

aws ses create-configuration-set-event-destination \
  --configuration-set-name my-first-configuration-set \
  --event-destination "Name=dev-delivery,Enabled=true,MatchingEventTypes=delivery,SNSDestination={TopicARN=$DELIVERY_TOPIC_ARN}" \
  --region $REGION \
  --profile ses-admin

aws ses create-configuration-set-event-destination \
  --configuration-set-name my-first-configuration-set \
  --event-destination "Name=dev-bounce,Enabled=true,MatchingEventTypes=bounce,SNSDestination={TopicARN=$BOUNCE_TOPIC_ARN}" \
  --region $REGION \
  --profile ses-admin

aws ses create-configuration-set-event-destination \
  --configuration-set-name my-first-configuration-set \
  --event-destination "Name=dev-complaint,Enabled=true,MatchingEventTypes=complaint,SNSDestination={TopicARN=$COMPLAINT_TOPIC_ARN}" \
  --region $REGION \
  --profile ses-admin

echo "✅ SES event destinations created"
echo ""
echo "🎉 Development SNS setup complete!"
echo ""
echo "Next steps:"
echo "1. Start your dev app on ngrok URL"
echo "2. Send test email"
echo "3. Check console logs for SNS confirmation"
echo "4. Confirm subscriptions (webhook will auto-confirm)"
echo ""
echo "⚠️  When ngrok URL changes, run: bash scripts/update-dev-sns-webhook.sh <new-url>"
