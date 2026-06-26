# task_definitions.tf - ECS Task Definitions

# Redis Task Definition
resource "aws_ecs_task_definition" "redis" {
  family                   = "${local.full_project_name}-redis"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = local.current_env.redis_cpu
  memory                   = local.current_env.redis_memory
  execution_role_arn       = aws_iam_role.ecs_task_execution_role.arn
  task_role_arn            = aws_iam_role.ecs_task_role.arn

  container_definitions = jsonencode([
    {
      name  = "redis"
      image = aws_ecr_repository.redis.repository_url

      essential = true

      portMappings = [
        {
          containerPort = var.redis_port
          protocol      = "tcp"
        }
      ]

      command = [
        "redis-server",
        "--appendonly", "yes",
        "--maxmemory", "256mb",
        "--maxmemory-policy", "noeviction"
      ]

      mountPoints = []

      healthCheck = {
        command     = ["CMD", "redis-cli", "ping"]
        interval    = 30
        timeout     = 5
        retries     = 3
        startPeriod = 10
      }

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.redis.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "ecs"
        }
      }
    }
  ])


  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-redis-task"
  })
}

# App Task Definition
resource "aws_ecs_task_definition" "app" {
  family                   = "${local.full_project_name}-app"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = local.current_env.app_cpu
  memory                   = local.current_env.app_memory
  execution_role_arn       = aws_iam_role.ecs_task_execution_role.arn
  task_role_arn            = aws_iam_role.ecs_task_role.arn

  container_definitions = jsonencode([
    {
      name  = "app"
      image = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"

      essential = true

      portMappings = [
        {
          containerPort = var.app_port
          protocol      = "tcp"
        }
      ]

      environment = [
        {
          name  = "NODE_ENV"
          value = "production"
        },
        {
          name  = "PORT"
          value = tostring(var.app_port)
        },
        {
          name  = "REDIS_URL"
          value = "redis://${aws_elasticache_cluster.main.cache_nodes[0].address}:${aws_elasticache_cluster.main.port}"
        },
        {
          name  = "HOST"
          value = "0.0.0.0"
        },
        {
          name  = "SCOPES"
          value = "read_orders,read_products,read_script_tags,write_cart_transforms,read_cart_transforms,write_products,write_script_tags,write_store_credit_account_transactions,read_customers,read_store_credit_accounts,write_store_credit_account_transactions,write_orders,read_delivery_customizations,write_delivery_customizations,write_shipping,write_draft_orders,read_inventory,read_locations,read_publications,unauthenticated_read_checkouts,unauthenticated_write_checkouts"
        },
        {
          name  = "SHOPIFY_APP_URL"
          value = local.environment == "production" ? "https://app.stackback.ai" : "https://stage.stackback.ai"
        },
        {
          name  = "SHOPIFY_APP_TITLE"
          value = local.environment == "production" ? "SB Prepaid Subscriptions" : "StackBack Stage"
        },
        {
          name  = "APP_ENV"
          value = local.environment # "stage" or "production"
        }
      ]

      secrets = [
        {
          name      = "SUPABASE_URL"
          valueFrom = aws_ssm_parameter.supabase_url.arn
        },
        {
          name      = "SUPABASE_ANON_KEY"
          valueFrom = aws_ssm_parameter.supabase_anon_key.arn
        },
        {
          name      = "SUPABASE_SERVICE_ROLE_KEY"
          valueFrom = aws_ssm_parameter.supabase_service_role_key.arn
        },
        {
          name      = "SHOPIFY_API_KEY"
          valueFrom = aws_ssm_parameter.shopify_api_key.arn
        },
        {
          name      = "SHOPIFY_API_SECRET"
          valueFrom = aws_ssm_parameter.shopify_api_secret.arn
        },
        {
          name      = "DATABASE_URL"
          valueFrom = aws_ssm_parameter.database_url.arn
        },
        {
          name      = "AWS_SES_REGION"
          valueFrom = aws_ssm_parameter.aws_ses_region.arn
        },
        {
          name      = "AWS_SES_FROM_EMAIL"
          valueFrom = aws_ssm_parameter.aws_ses_from_email.arn
        },
        {
          name      = "AWS_ACCESS_KEY_ID"
          valueFrom = aws_ssm_parameter.aws_access_key_id.arn
        },
        {
          name      = "AWS_SECRET_ACCESS_KEY"
          valueFrom = aws_ssm_parameter.aws_secret_access_key.arn
        },
        {
          name      = "AWS_SES_CONFIG_SET"
          valueFrom = aws_ssm_parameter.aws_ses_config_set.arn
        },
        {
          name      = "SHOPIFY_APP_ID"
          valueFrom = aws_ssm_parameter.shopify_app_id.arn
        },
        {
          name      = "SHOPIFY_BILLING_TEST"
          valueFrom = aws_ssm_parameter.shopify_billing_test.arn
        },
        {
          name      = "WHATSAPP_MASTER_KEY"
          valueFrom = aws_ssm_parameter.whatsapp_master_key.arn
        },
        {
          name      = "META_APP_SECRET"
          valueFrom = aws_ssm_parameter.meta_app_secret.arn
        },
        {
          name      = "META_WEBHOOK_VERIFY_TOKEN"
          valueFrom = aws_ssm_parameter.meta_webhook_verify_token.arn
        }
      ]

      healthCheck = {
        command     = ["CMD-SHELL", "curl -f http://localhost:${var.app_port}/healthz || exit 1"]
        interval    = 30
        timeout     = 10
        retries     = 3
        startPeriod = 60
      }

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.app.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "ecs"
        }
      }

    }
  ])

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-app-task"
  })
}