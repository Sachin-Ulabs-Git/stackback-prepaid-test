#!/bin/bash
# Cleanup development SNS topics and event destinations

REGION="ap-south-1"

echo "🗑️  Cleaning up development SNS resources..."
echo ""

# Get topic ARNs
DELIVERY_TOPIC_ARN=$(aws sns list-topics --region $REGION --profile ses-admin --query "Topics[?contains(TopicArn, 'dev-ses-delivery')].TopicArn" --output text)
BOUNCE_TOPIC_ARN=$(aws sns list-topics --region $REGION --profile ses-admin --query "Topics[?contains(TopicArn, 'dev-ses-bounce')].TopicArn" --output text)
COMPLAINT_TOPIC_ARN=$(aws sns list-topics --region $REGION --profile ses-admin --query "Topics[?contains(TopicArn, 'dev-ses-complaint')].TopicArn" --output text)

# Delete SES event destinations
echo "Removing SES event destinations..."

aws ses delete-configuration-set-event-destination \
  --configuration-set-name my-first-configuration-set \
  --event-destination-name dev-delivery \
  --region $REGION \
  --profile ses-admin 2>/dev/null

aws ses delete-configuration-set-event-destination \
  --configuration-set-name my-first-configuration-set \
  --event-destination-name dev-bounce \
  --region $REGION \
  --profile ses-admin 2>/dev/null

aws ses delete-configuration-set-event-destination \
  --configuration-set-name my-first-configuration-set \
  --event-destination-name dev-complaint \
  --region $REGION \
  --profile ses-admin 2>/dev/null

echo "✅ Event destinations removed"
echo ""

# Delete SNS topics (this also deletes subscriptions)
echo "Deleting SNS topics..."

[ ! -z "$DELIVERY_TOPIC_ARN" ] && aws sns delete-topic --topic-arn $DELIVERY_TOPIC_ARN --region $REGION --profile ses-admin
[ ! -z "$BOUNCE_TOPIC_ARN" ] && aws sns delete-topic --topic-arn $BOUNCE_TOPIC_ARN --region $REGION --profile ses-admin
[ ! -z "$COMPLAINT_TOPIC_ARN" ] && aws sns delete-topic --topic-arn $COMPLAINT_TOPIC_ARN --region $REGION --profile ses-admin

echo "✅ SNS topics deleted"
echo ""
echo "🎉 Development SNS cleanup complete!"
