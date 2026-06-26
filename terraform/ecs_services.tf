# ecs_services.tf - ECS Services configuration

# Service Discovery Namespace - Environment-specific
resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "${var.project_name}-${local.environment}.local"
  vpc  = aws_vpc.main.id

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-service-discovery"
  })
}

# Service Discovery Service for Redis
resource "aws_service_discovery_service" "redis" {
  name = "redis"

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main.id

    dns_records {
      ttl  = 10
      type = "A"
    }

    routing_policy = "MULTIVALUE"
  }


  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-redis-discovery"
  })
}

# Redis ECS Service
# desired_count = 0: replaced by ElastiCache (terraform/elasticache.tf).
# Service + task def + ECR image kept in place as a fast rollback option.
# Full removal of Fargate Redis infrastructure deferred to a follow-up PR
# after a few days of confidence in ElastiCache.
resource "aws_ecs_service" "redis" {
  name            = "${local.full_project_name}-redis"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.redis.arn
  desired_count   = 0
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs_redis.id]
    subnets          = aws_subnet.private[*].id
    assign_public_ip = false
  }

  service_registries {
    registry_arn = aws_service_discovery_service.redis.arn
  }

  deployment_maximum_percent         = 200
  deployment_minimum_healthy_percent = 100

  # Note: lifecycle.ignore_changes will be added after initial deployment
  # This allows Terraform to set the correct initial desired_count first

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-redis-service"
  })
}

# App ECS Service
resource "aws_ecs_service" "app" {
  name            = "${local.full_project_name}-app"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = local.current_env.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs_app.id]
    subnets          = aws_subnet.private[*].id
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = "app"
    container_port   = var.app_port
  }

  deployment_maximum_percent         = 200
  deployment_minimum_healthy_percent = 50

  # Wait for ALB and ElastiCache to be ready
  depends_on = [
    aws_lb_listener.app_https,
    aws_elasticache_cluster.main
  ]

  # Note: lifecycle.ignore_changes will be added after initial deployment
  # This allows Terraform to set the correct initial desired_count first

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-app-service"
  })
}

# Auto Scaling Target for App Service
resource "aws_appautoscaling_target" "ecs_target" {
  max_capacity       = local.current_env.max_capacity
  min_capacity       = local.current_env.min_capacity
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.app.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

# Auto Scaling Policy - CPU
resource "aws_appautoscaling_policy" "ecs_policy_cpu" {
  name               = "${var.project_name}-${local.environment}-cpu-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs_target.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs_target.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs_target.service_namespace

  target_tracking_scaling_policy_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
    target_value = 70.0
  }
}

# Auto Scaling Policy - Memory
resource "aws_appautoscaling_policy" "ecs_policy_memory" {
  name               = "${var.project_name}-${local.environment}-memory-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs_target.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs_target.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs_target.service_namespace

  target_tracking_scaling_policy_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageMemoryUtilization"
    }
    target_value = 80.0
  }
}

# Auto Scaling Policy - ALB Request Count Per Target
# CPU/memory scaling is reactive — by the time average CPU hits 70%, existing
# tasks are already strained and scale-up is 2-3 min behind. Request-count
# scaling is proactive — it sees the spike in incoming request rate and starts
# scaling before CPU pressure builds. Target: 500 req/min per task.
resource "aws_appautoscaling_policy" "ecs_policy_requests" {
  name               = "${var.project_name}-${local.environment}-request-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.ecs_target.resource_id
  scalable_dimension = aws_appautoscaling_target.ecs_target.scalable_dimension
  service_namespace  = aws_appautoscaling_target.ecs_target.service_namespace

  target_tracking_scaling_policy_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_lb.main.arn_suffix}/${aws_lb_target_group.app.arn_suffix}"
    }
    target_value = 500
  }
}