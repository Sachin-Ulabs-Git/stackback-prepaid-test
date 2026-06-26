#!/bin/bash

# Setup AWS SES email tracking with SNS
# Run this script to create the infrastructure for email delivery tracking

REGION="ap-south-1"

echo "📧 Setting up SES email delivery tracking..."

# 1. Create SNS topics for email events
echo "📬 Creating SNS topics..."

# Delivery notifications
aws sns create-topic \
  --name ses-delivery-notifications \
  --region $REGION

# Bounce notifications
aws sns create-topic \
  --name ses-bounce-notifications \
  --region $REGION

# Complaint notifications
aws sns create-topic \
  --name ses-complaint-notifications \
  --region $REGION

# 2. Create SES Configuration Set
echo "⚙️ Creating SES Configuration Set..."

aws ses create-configuration-set \
  --configuration-set Name=email-tracking \
  --region $REGION

# 3. Add SNS event destinations to configuration set
echo "🔔 Adding event destinations..."

# Get SNS topic ARNs
DELIVERY_TOPIC_ARN=$(aws sns list-topics --region $REGION --query "Topics[?contains(TopicArn, 'ses-delivery-notifications')].TopicArn" --output text)
BOUNCE_TOPIC_ARN=$(aws sns list-topics --region $REGION --query "Topics[?contains(TopicArn, 'ses-bounce-notifications')].TopicArn" --output text)
COMPLAINT_TOPIC_ARN=$(aws sns list-topics --region $REGION --query "Topics[?contains(TopicArn, 'ses-complaint-notifications')].TopicArn" --output text)

# Add delivery event destination
aws ses put-configuration-set-event-destination \
  --configuration-set-name email-tracking \
  --event-destination Name=delivery-destination,Enabled=true,MatchingEventTypes=delivery,SNSDestination={TopicARN=$DELIVERY_TOPIC_ARN} \
  --region $REGION

# Add bounce event destination
aws ses put-configuration-set-event-destination \
  --configuration-set-name email-tracking \
  --event-destination Name=bounce-destination,Enabled=true,MatchingEventTypes=bounce,SNSDestination={TopicARN=$BOUNCE_TOPIC_ARN} \
  --region $REGION

# Add complaint event destination
aws ses put-configuration-set-event-destination \
  --configuration-set-name email-tracking \
  --event-destination Name=complaint-destination,Enabled=true,MatchingEventTypes=complaint,SNSDestination={TopicARN=$COMPLAINT_TOPIC_ARN} \
  --region $REGION

echo "✅ SES tracking setup complete!"
echo "📋 Next steps:"
echo "1. Subscribe to SNS topics (HTTP endpoint or email)"
echo "2. Update email-ses.server.ts to use 'email-tracking' configuration set"
echo "3. Create webhook endpoint to receive SNS notifications"
