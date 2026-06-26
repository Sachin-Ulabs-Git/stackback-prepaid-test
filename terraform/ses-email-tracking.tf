# ses-email-tracking.tf - SES Email Event Tracking Infrastructure
# Uses EXISTING SES configuration set, creates SNS topics and event destinations

# ==========================================
# LOCALS - Configuration
# ==========================================

locals {
  # Environment-specific SES configuration set
  # Stage: ulabs-subscription-app-stage-config
  # Production: ulabs-subscription-app-production-config
  ses_config_set_name = "${local.full_project_name}-config"

  # Environment-specific webhook URL
  webhook_url = local.environment == "production" ? "https://app.stackback.ai/webhooks/sns/email-events" : "https://stage.stackback.ai/webhooks/sns/email-events"
}

# ==========================================
# SNS TOPICS - Email Event Notifications
# ==========================================

# Delivery notifications
resource "aws_sns_topic" "ses_delivery" {
  name = "${local.full_project_name}-ses-delivery"

  tags = merge(local.common_tags, {
    Name        = "${local.full_project_name}-ses-delivery"
    Description = "SES email delivery notifications"
  })
}

# Bounce notifications
resource "aws_sns_topic" "ses_bounce" {
  name = "${local.full_project_name}-ses-bounce"

  tags = merge(local.common_tags, {
    Name        = "${local.full_project_name}-ses-bounce"
    Description = "SES email bounce notifications"
  })
}

# Complaint notifications
resource "aws_sns_topic" "ses_complaint" {
  name = "${local.full_project_name}-ses-complaint"

  tags = merge(local.common_tags, {
    Name        = "${local.full_project_name}-ses-complaint"
    Description = "SES email complaint notifications"
  })
}

# ==========================================
# SNS TOPIC SUBSCRIPTIONS - App Webhooks
# ==========================================

# Subscribe app webhook to delivery notifications
resource "aws_sns_topic_subscription" "delivery_webhook" {
  topic_arn = aws_sns_topic.ses_delivery.arn
  protocol  = "https"
  endpoint  = local.webhook_url

  # Webhook will auto-confirm via code
  endpoint_auto_confirms = false
}

# Subscribe app webhook to bounce notifications
resource "aws_sns_topic_subscription" "bounce_webhook" {
  topic_arn = aws_sns_topic.ses_bounce.arn
  protocol  = "https"
  endpoint  = local.webhook_url

  endpoint_auto_confirms = false
}

# Subscribe app webhook to complaint notifications
resource "aws_sns_topic_subscription" "complaint_webhook" {
  topic_arn = aws_sns_topic.ses_complaint.arn
  protocol  = "https"
  endpoint  = local.webhook_url

  endpoint_auto_confirms = false
}

# ==========================================
# SES EVENT DESTINATIONS
# Add to EXISTING configuration set
# ==========================================

# Delivery event destination
resource "aws_ses_event_destination" "delivery" {
  name                   = "${local.full_project_name}-delivery"
  configuration_set_name = local.ses_config_set_name
  enabled                = true
  matching_types         = ["delivery"]

  sns_destination {
    topic_arn = aws_sns_topic.ses_delivery.arn
  }
}

# Bounce event destination
resource "aws_ses_event_destination" "bounce" {
  name                   = "${local.full_project_name}-bounce"
  configuration_set_name = local.ses_config_set_name
  enabled                = true
  matching_types         = ["bounce"]

  sns_destination {
    topic_arn = aws_sns_topic.ses_bounce.arn
  }
}

# Complaint event destination
resource "aws_ses_event_destination" "complaint" {
  name                   = "${local.full_project_name}-complaint"
  configuration_set_name = local.ses_config_set_name
  enabled                = true
  matching_types         = ["complaint"]

  sns_destination {
    topic_arn = aws_sns_topic.ses_complaint.arn
  }
}

# Send event (when SES accepts the email)
resource "aws_ses_event_destination" "send" {
  name                   = "${local.full_project_name}-send"
  configuration_set_name = local.ses_config_set_name
  enabled                = true
  matching_types         = ["send"]

  sns_destination {
    topic_arn = aws_sns_topic.ses_delivery.arn
  }
}

# Reject event (when SES rejects before sending)
resource "aws_ses_event_destination" "reject" {
  name                   = "${local.full_project_name}-reject"
  configuration_set_name = local.ses_config_set_name
  enabled                = true
  matching_types         = ["reject"]

  sns_destination {
    topic_arn = aws_sns_topic.ses_bounce.arn
  }
}

# ==========================================
# OUTPUTS
# ==========================================

output "ses_config_set_name" {
  description = "SES configuration set name (existing, not created by Terraform)"
  value       = local.ses_config_set_name
}

output "sns_topics" {
  description = "SNS topic ARNs for email events"
  value = {
    delivery  = aws_sns_topic.ses_delivery.arn
    bounce    = aws_sns_topic.ses_bounce.arn
    complaint = aws_sns_topic.ses_complaint.arn
  }
}

output "webhook_endpoint" {
  description = "Webhook endpoint URL for SNS subscriptions"
  value       = local.webhook_url
}

output "email_tracking_setup" {
  description = "Email tracking infrastructure status"
  value       = <<-EOT

  ✅ Email Tracking Infrastructure Created

  Configuration Set: ${local.ses_config_set_name} (existing)
  Webhook URL: ${local.webhook_url}

  SNS Topics:
  - Delivery: ${aws_sns_topic.ses_delivery.name}
  - Bounce: ${aws_sns_topic.ses_bounce.name}
  - Complaint: ${aws_sns_topic.ses_complaint.name}

  Next: Confirm SNS subscriptions via webhook auto-confirmation

  EOT
}
