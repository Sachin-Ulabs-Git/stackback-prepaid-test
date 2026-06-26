# elasticache.tf - Managed Redis to replace Fargate Redis container
#
# Replaces the self-hosted Redis container (task_definitions.tf) with a managed
# ElastiCache cluster. The Fargate Redis is left in place during Phase 1 + 2 as
# a rollback safety net and removed in Phase 3 after 1 week of stable operation.
#
# Design choices:
#   - Single node t4g.micro: ~$10/mo, sufficient for launch traffic
#   - allkeys-lru eviction: prevents the noeviction crash the Fargate Redis has
#   - No AUTH, no TLS: private subnets + SG restrictions are enough for launch.
#     Hardening (AUTH/TLS) deferred — would need a code change in
#     app/services/queue/shop-queue-manager.ts to inject password + tls options.

# Subnet group — uses same private subnets as ECS (defined in main.tf)
resource "aws_elasticache_subnet_group" "main" {
  name       = "${local.full_project_name}-cache-subnet-group"
  subnet_ids = aws_subnet.private[*].id

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-cache-subnet-group"
  })
}

# Security group — only allow ingress from the app SG on Redis port
resource "aws_security_group" "elasticache" {
  name_prefix = "${var.project_name}-${local.environment}-cache-"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "Redis from app"
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.ecs_app.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-cache-sg"
  })

  lifecycle {
    create_before_destroy = true
  }
}

# Parameter group — set allkeys-lru eviction policy.
# The Fargate Redis uses noeviction which CRASHES on memory pressure.
# allkeys-lru evicts the least-recently-used key when memory fills, which is
# safe because BullMQ jobs are recoverable from Postgres (job-recovery.ts) and
# the shop profile cache has a 1-hour TTL.
resource "aws_elasticache_parameter_group" "main" {
  name   = "${local.full_project_name}-cache-params"
  family = "redis7"

  parameter {
    name  = "maxmemory-policy"
    value = "allkeys-lru"
  }

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-cache-params"
  })
}

# The cluster itself — single node, t4g.micro
resource "aws_elasticache_cluster" "main" {
  cluster_id           = "${local.full_project_name}-cache"
  engine               = "redis"
  engine_version       = "7.1"
  node_type            = "cache.t4g.micro"
  num_cache_nodes      = 1
  port                 = 6379
  parameter_group_name = aws_elasticache_parameter_group.main.name
  subnet_group_name    = aws_elasticache_subnet_group.main.name
  security_group_ids   = [aws_security_group.elasticache.id]

  # Snapshot config — minimal because data is recoverable from Postgres
  snapshot_retention_limit = 1
  snapshot_window          = "02:00-03:00"
  maintenance_window       = "sun:03:00-sun:04:00"

  # Apply changes immediately in stage, defer to maintenance window in prod
  apply_immediately = local.environment != "production"

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-cache"
  })
}

output "elasticache_endpoint" {
  description = "ElastiCache Redis endpoint URL"
  value       = "redis://${aws_elasticache_cluster.main.cache_nodes[0].address}:${aws_elasticache_cluster.main.port}"
}
