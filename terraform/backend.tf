# backend.tf - Terraform backend configuration

terraform {
  backend "s3" {
    bucket               = "ulabs-terraform-state-ap-south-1"
    key                  = "ulabs-subscription-app/terraform.tfstate"
    region               = "ap-south-1"
    dynamodb_table       = "terraform-locks"
    encrypt              = true
    workspace_key_prefix = "workspaces"
  }
}