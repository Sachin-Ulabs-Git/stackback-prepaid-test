# security_groups.tf - Security groups for ECS services

# Application Load Balancer Security Group - Environment-specific
resource "aws_security_group" "alb" {
  name_prefix = "${var.project_name}-${local.environment}-alb-"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-alb-sg"
  })

  lifecycle {
    create_before_destroy = true
  }
}

# ECS App Service Security Group - Environment-specific
resource "aws_security_group" "ecs_app" {
  name_prefix = "${var.project_name}-${local.environment}-app-"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "HTTP from ALB"
    from_port       = var.app_port
    to_port         = var.app_port
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-app-sg"
  })

  lifecycle {
    create_before_destroy = true
  }
}

# ECS Redis Service Security Group - Environment-specific
resource "aws_security_group" "ecs_redis" {
  name_prefix = "${var.project_name}-${local.environment}-redis-"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "Redis from app"
    from_port       = var.redis_port
    to_port         = var.redis_port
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
    Name = "${var.project_name}-${local.environment}-redis-sg"
  })

  lifecycle {
    create_before_destroy = true
  }
}

