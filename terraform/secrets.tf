# secrets.tf - Environment variable and secret management

variable "image_tag" {
  description = "Docker image tag (usually git commit hash)"
  type        = string
  default     = "latest"
}

# Variables for CI/CD (GitHub secrets) - optional for local development
variable "supabase_url" {
  description = "Supabase project URL (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "supabase_anon_key" {
  description = "Supabase anonymous key (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "supabase_service_role_key" {
  description = "Supabase service role key (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "shopify_api_key" {
  description = "Shopify API key (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "shopify_api_secret" {
  description = "Shopify API secret (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "database_url" {
  description = "Database connection URL (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "shopify_app_title" {
  description = "Shopify app title (CI/CD only)"
  type        = string
  default     = null
}

variable "aws_ses_region" {
  description = "AWS SES Region (CI/CD only)"
  type        = string
  default     = null
}

variable "aws_ses_from_email" {
  description = "AWS SES From Email (CI/CD only)"
  type        = string
  default     = null
}

variable "aws_access_key_id" {
  description = "AWS Access Key ID for SES (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "aws_secret_access_key" {
  description = "AWS Secret Access Key for SES (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "aws_ses_config_set" {
  description = "AWS SES Configuration Set name (CI/CD only)"
  type        = string
  default     = null
}

variable "shopify_app_id" {
  description = "Shopify App ID for metaobject namespace (CI/CD only)"
  type        = string
  default     = null
}

variable "shopify_billing_test" {
  description = "Enable test billing mode for UAT (CI/CD only)"
  type        = string
  default     = null
}

variable "whatsapp_master_key" {
  description = "Master key for encrypting per-shop WhatsApp credentials (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "meta_app_secret" {
  description = "Meta app secret for WhatsApp webhook signature verification (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

variable "meta_webhook_verify_token" {
  description = "Meta webhook verify token for WhatsApp subscription handshake (CI/CD only)"
  type        = string
  sensitive   = true
  default     = null
}

# Parse environment file based on current workspace
locals {
  # Read environment file (environment is defined in locals.tf)
  env_file_path    = "${path.module}/../environments/${local.environment}.env"
  env_file_content = fileexists(local.env_file_path) ? file(local.env_file_path) : ""

  # Parse .env file into key-value pairs
  env_lines = split("\n", local.env_file_content)
  env_pairs = [
    for line in local.env_lines :
    split("=", line) if length(split("=", line)) >= 2 && !startswith(trimspace(line), "#") && trimspace(line) != ""
  ]
  env_map = {
    for pair in local.env_pairs :
    pair[0] => join("=", slice(pair, 1, length(pair)))
  }

  # Detect if running in CI by checking if any TF_VAR variables are provided
  is_ci = var.supabase_url != null

  # Use hybrid approach: CI uses TF_VAR_*, local uses .env files
  secrets = local.is_ci ? {
    # CI/CD: Use variables from GitHub secrets (TF_VAR_*)
    supabase_url              = var.supabase_url != null ? var.supabase_url : ""
    supabase_anon_key         = var.supabase_anon_key != null ? var.supabase_anon_key : ""
    supabase_service_role_key = var.supabase_service_role_key != null ? var.supabase_service_role_key : ""
    shopify_api_key           = var.shopify_api_key != null ? var.shopify_api_key : ""
    shopify_api_secret        = var.shopify_api_secret != null ? var.shopify_api_secret : ""
    database_url              = var.database_url != null ? var.database_url : ""
    shopify_app_title         = var.shopify_app_title != null ? var.shopify_app_title : ""
    aws_ses_region            = var.aws_ses_region != null ? var.aws_ses_region : "ap-south-1"
    aws_ses_from_email        = var.aws_ses_from_email != null ? var.aws_ses_from_email : "send@stackback.ai"
    aws_access_key_id         = var.aws_access_key_id != null ? var.aws_access_key_id : ""
    aws_secret_access_key     = var.aws_secret_access_key != null ? var.aws_secret_access_key : ""
    aws_ses_config_set        = var.aws_ses_config_set != null ? var.aws_ses_config_set : "my-first-configuration-set"
    shopify_app_id            = var.shopify_app_id != null ? var.shopify_app_id : ""
    shopify_billing_test      = var.shopify_billing_test != null ? var.shopify_billing_test : "false"
    whatsapp_master_key       = var.whatsapp_master_key != null ? var.whatsapp_master_key : ""
    meta_app_secret           = var.meta_app_secret != null ? var.meta_app_secret : ""
    meta_webhook_verify_token = var.meta_webhook_verify_token != null ? var.meta_webhook_verify_token : ""
    } : {
    # Local: Parse from .env file
    supabase_url              = lookup(local.env_map, "SUPABASE_URL", "")
    supabase_anon_key         = lookup(local.env_map, "SUPABASE_ANON_KEY", "")
    supabase_service_role_key = lookup(local.env_map, "SUPABASE_SERVICE_ROLE_KEY", "")
    shopify_api_key           = lookup(local.env_map, "SHOPIFY_API_KEY", "")
    shopify_api_secret        = lookup(local.env_map, "SHOPIFY_API_SECRET", "")
    database_url              = lookup(local.env_map, "DATABASE_URL", "")
    shopify_app_title         = lookup(local.env_map, "SHOPIFY_APP_TITLE", "")
    aws_ses_region            = lookup(local.env_map, "AWS_SES_REGION", "ap-south-1")
    aws_ses_from_email        = lookup(local.env_map, "AWS_SES_FROM_EMAIL", "send@stackback.ai")
    aws_access_key_id         = lookup(local.env_map, "AWS_ACCESS_KEY_ID", "")
    aws_secret_access_key     = lookup(local.env_map, "AWS_SECRET_ACCESS_KEY", "")
    aws_ses_config_set        = lookup(local.env_map, "AWS_SES_CONFIG_SET", "my-first-configuration-set")
    shopify_app_id            = lookup(local.env_map, "SHOPIFY_APP_ID", "")
    shopify_billing_test      = lookup(local.env_map, "SHOPIFY_BILLING_TEST", "false")
    whatsapp_master_key       = lookup(local.env_map, "WHATSAPP_MASTER_KEY", "")
    meta_app_secret           = lookup(local.env_map, "META_APP_SECRET", "")
    meta_webhook_verify_token = lookup(local.env_map, "META_WEBHOOK_VERIFY_TOKEN", "")
  }
}

# Validation to ensure required secrets are loaded from .env file
resource "null_resource" "validate_secrets" {
  count = alltrue([
    local.secrets.supabase_url != "",
    local.secrets.supabase_anon_key != "",
    local.secrets.supabase_service_role_key != "",
    local.secrets.shopify_api_key != "",
    local.secrets.shopify_api_secret != "",
    local.secrets.database_url != ""
  ]) ? 0 : 1

  provisioner "local-exec" {
    command = <<-EOT
      echo "ERROR: Missing required environment variables in ${local.env_file_path}"
      echo "Current environment: ${local.environment}"
      echo "Please ensure the following variables are set in the .env file:"
      echo "  - SUPABASE_URL"
      echo "  - SUPABASE_ANON_KEY"
      echo "  - SUPABASE_SERVICE_ROLE_KEY"
      echo "  - SHOPIFY_API_KEY"
      echo "  - SHOPIFY_API_SECRET"
      echo "  - DATABASE_URL"
      exit 1
    EOT
  }
}