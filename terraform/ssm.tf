# ssm.tf - Systems Manager Parameter Store for secrets

# Supabase URL
resource "aws_ssm_parameter" "supabase_url" {
  name      = "/${local.full_project_name}/supabase/url"
  type      = "SecureString"
  value     = local.secrets.supabase_url
  overwrite = true

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-supabase-url"
  })
}

# Supabase Anonymous Key
resource "aws_ssm_parameter" "supabase_anon_key" {
  name      = "/${local.full_project_name}/supabase/anon-key"
  type      = "SecureString"
  value     = local.secrets.supabase_anon_key
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-supabase-anon-key"
  }
}

# Supabase Service Role Key
resource "aws_ssm_parameter" "supabase_service_role_key" {
  name      = "/${local.full_project_name}/supabase/service-role-key"
  type      = "SecureString"
  value     = local.secrets.supabase_service_role_key
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-supabase-service-role-key"
  }
}

# Shopify API Key
resource "aws_ssm_parameter" "shopify_api_key" {
  name      = "/${local.full_project_name}/shopify/api-key"
  type      = "SecureString"
  value     = local.secrets.shopify_api_key
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-shopify-api-key"
  }
}

# Shopify API Secret
resource "aws_ssm_parameter" "shopify_api_secret" {
  name      = "/${local.full_project_name}/shopify/api-secret"
  type      = "SecureString"
  value     = local.secrets.shopify_api_secret
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-shopify-api-secret"
  }
}

# Database URL
resource "aws_ssm_parameter" "database_url" {
  name      = "/${local.full_project_name}/database/url"
  type      = "SecureString"
  value     = local.secrets.database_url
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-database-url"
  }
}

# AWS SES Region
resource "aws_ssm_parameter" "aws_ses_region" {
  name      = "/${local.full_project_name}/aws-ses/region"
  type      = "String"
  value     = local.secrets.aws_ses_region
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-aws-ses-region"
  }
}

# AWS SES From Email
resource "aws_ssm_parameter" "aws_ses_from_email" {
  name      = "/${local.full_project_name}/aws-ses/from-email"
  type      = "String"
  value     = local.secrets.aws_ses_from_email
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-aws-ses-from-email"
  }
}

# AWS Access Key ID
resource "aws_ssm_parameter" "aws_access_key_id" {
  name      = "/${local.full_project_name}/aws/access-key-id"
  type      = "SecureString"
  value     = local.secrets.aws_access_key_id
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-aws-access-key-id"
  }
}

# AWS Secret Access Key
resource "aws_ssm_parameter" "aws_secret_access_key" {
  name      = "/${local.full_project_name}/aws/secret-access-key"
  type      = "SecureString"
  value     = local.secrets.aws_secret_access_key
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-aws-secret-access-key"
  }
}

# AWS SES Configuration Set Name
resource "aws_ssm_parameter" "aws_ses_config_set" {
  name      = "/${local.full_project_name}/aws-ses/config-set"
  type      = "String"
  value     = local.secrets.aws_ses_config_set
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-aws-ses-config-set"
  }
}

# Shopify App ID
resource "aws_ssm_parameter" "shopify_app_id" {
  name      = "/${local.full_project_name}/shopify/app-id"
  type      = "String"
  value     = local.secrets.shopify_app_id
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-shopify-app-id"
  }
}

# Shopify Billing Test Mode
resource "aws_ssm_parameter" "shopify_billing_test" {
  name      = "/${local.full_project_name}/shopify/billing-test"
  type      = "String"
  value     = local.secrets.shopify_billing_test
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-shopify-billing-test"
  }
}

# WhatsApp Master Key (encrypts per-shop WhatsApp credentials)
resource "aws_ssm_parameter" "whatsapp_master_key" {
  name      = "/${local.full_project_name}/whatsapp/master-key"
  type      = "SecureString"
  value     = local.secrets.whatsapp_master_key
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-whatsapp-master-key"
  }
}

# Meta App Secret (WhatsApp webhook signature verification)
resource "aws_ssm_parameter" "meta_app_secret" {
  name      = "/${local.full_project_name}/meta/app-secret"
  type      = "SecureString"
  value     = local.secrets.meta_app_secret
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-meta-app-secret"
  }
}

# Meta Webhook Verify Token (WhatsApp subscription handshake)
resource "aws_ssm_parameter" "meta_webhook_verify_token" {
  name      = "/${local.full_project_name}/meta/webhook-verify-token"
  type      = "SecureString"
  value     = local.secrets.meta_webhook_verify_token
  overwrite = true

  tags = {
    Name = "${local.full_project_name}-meta-webhook-verify-token"
  }
}