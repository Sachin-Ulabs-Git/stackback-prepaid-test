# variables.tf - Input variables for Terraform configuration

variable "aws_region" {
  description = "AWS region for resources"
  type        = string
  default     = "ap-south-1"
}

# Environment is now determined from terraform workspace
# Use: terraform workspace select stage|production

variable "project_name" {
  description = "Base name of the project"
  type        = string
  default     = "ulabs-subscription-app"
}

# VPC CIDR is now handled by locals.tf based on environment

variable "app_port" {
  description = "Port for the application"
  type        = number
  default     = 3000
}

variable "redis_port" {
  description = "Port for Redis"
  type        = number
  default     = 6379
}

# Resource allocation is now handled by locals.tf based on environment

# Secrets are now handled in secrets.tf