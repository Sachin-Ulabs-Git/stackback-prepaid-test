# locals.tf - Local values and environment-specific configurations

locals {
  # Determine environment from workspace
  environment = terraform.workspace == "default" ? "stage" : terraform.workspace
  
  # Full project name with environment
  full_project_name = "${var.project_name}-${local.environment}"
  
  # Environment-specific configurations
  environment_config = {
    stage = {
      # Resource allocation for staging
      app_cpu          = 256
      app_memory       = 512
      redis_cpu        = 256
      redis_memory     = 512
      desired_count    = 1
      
      # Scaling configuration
      min_capacity     = 1
      max_capacity     = 3
      
      # Log retention
      log_retention_days = 3
      
      # Health check configuration
      health_check_grace_period = 30
      
      # Load balancer configuration
      enable_deletion_protection = false
    }
    
    production = {
      # Resource allocation for production
      # Bumped from 512/1024 → 1024/2048 to give Node.js headroom for concurrent
      # webhook processing + Shopify API calls + SSR. Old 1 GB was tight enough
      # that webhook bursts could starve the container before auto-scaling kicked in.
      app_cpu          = 1024
      app_memory       = 2048
      redis_cpu        = 256
      redis_memory     = 512
      desired_count    = 1

      # Scaling configuration
      # max_capacity raised from 10 → 20 to give headroom for spiky traffic
      # (flash sales, webhook storms, viral merchant moments).
      min_capacity     = 2
      max_capacity     = 20
      
      # Log retention
      log_retention_days = 14
      
      # Health check configuration
      health_check_grace_period = 60
      
      # Load balancer configuration
      enable_deletion_protection = true
    }
  }
  
  # Current environment config
  current_env = local.environment_config[local.environment]
  
  # Common tags
  common_tags = {
    Project     = var.project_name
    Environment = local.environment
    ManagedBy   = "terraform"
    Region      = var.aws_region
  }
  
  # Environment-specific VPC CIDR (to avoid conflicts)
  vpc_cidr_map = {
    stage      = "10.0.0.0/16"
    production = "10.0.0.0/16"
  }
  
  vpc_cidr = local.vpc_cidr_map[local.environment]
}