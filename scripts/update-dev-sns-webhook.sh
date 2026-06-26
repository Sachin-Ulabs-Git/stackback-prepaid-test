#!/bin/bash
# Update dev SNS webhook endpoint when ngrok URL changes

if [ -z "$1" ]; then
  echo "❌ Error: Please provide ngrok URL"
  echo "Usage: bash scripts/update-dev-sns-webhook.sh https://your-ngrok-url.ngrok-free.app"
  exit 1
fi

REGION="ap-south-1"
NGROK_URL="$1"
WEBHOOK_ENDPOINT="${NGROK_URL}/webhooks/sns/email-events"

echo "🔄 Updating dev SNS webhook to: $WEBHOOK_ENDPOINT"
echo ""

# Get topic ARNs
DELIVERY_TOPIC_ARN=$(aws sns list-topics --region $REGION --profile ses-admin --query "Topics[?contains(TopicArn, 'dev-ses-delivery')].TopicArn" --output text)
BOUNCE_TOPIC_ARN=$(aws sns list-topics --region $REGION --profile ses-admin --query "Topics[?contains(TopicArn, 'dev-ses-bounce')].TopicArn" --output text)
COMPLAINT_TOPIC_ARN=$(aws sns list-topics --region $REGION --profile ses-admin --query "Topics[?contains(TopicArn, 'dev-ses-complaint')].TopicArn" --output text)

# Delete old subscriptions
echo "🗑️  Removing old subscriptions..."

for TOPIC in "$DELIVERY_TOPIC_ARN" "$BOUNCE_TOPIC_ARN" "$COMPLAINT_TOPIC_ARN"; do
  SUBSCRIPTIONS=$(aws sns list-subscriptions-by-topic --topic-arn $TOPIC --region $REGION --profile ses-admin --query "Subscriptions[?Protocol=='https'].SubscriptionArn" --output text)
  for SUB in $SUBSCRIPTIONS; do
    if [ "$SUB" != "PendingConfirmation" ]; then
      aws sns unsubscribe --subscription-arn $SUB --region $REGION --profile ses-admin
    fi
  done
done

echo "✅ Old subscriptions removed"
echo ""

# Create new subscriptions
echo "➕ Creating new subscriptions..."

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

echo "✅ New subscriptions created"
echo ""
echo "🎉 Webhook updated to: $WEBHOOK_ENDPOINT"
echo ""
echo "Next: Check your dev app console for SNS confirmation messages"
