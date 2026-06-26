# load_balancer.tf - Application Load Balancer configuration

# Application Load Balancer - Environment-specific
resource "aws_lb" "main" {
  name               = "ulabs-${local.environment}-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id

  enable_deletion_protection = false

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-alb"
  })
}

# Target Group for App Service - Environment-specific
resource "aws_lb_target_group" "app" {
  name        = "ulabs-${local.environment}-app-tg"
  port        = var.app_port
  protocol    = "HTTP"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"

  health_check {
    enabled             = true
    healthy_threshold   = 2
    unhealthy_threshold = 2
    timeout             = 10
    interval            = 30
    path                = "/healthz"
    matcher             = "200"
    port                = "traffic-port"
    protocol            = "HTTP"
  }

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-app-tg"
  })
}

# ALB HTTP Listener (will be replaced by redirect)
# Commented out since we're adding HTTPS redirect
# resource "aws_lb_listener" "app" {
#   load_balancer_arn = aws_lb.main.arn
#   port              = "80"
#   protocol          = "HTTP"

#   default_action {
#     type             = "forward"
#     target_group_arn = aws_lb_target_group.app.arn
#   }

#   tags = {
#     Name = "${var.project_name}-app-listener"
#   }
# }

# SSL Certificate - Environment-specific domain
resource "aws_acm_certificate" "main" {
  domain_name       = local.environment == "production" ? "app.stackback.ai" : "stage.stackback.ai"
  validation_method = "DNS"
  
  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-cert"
  })
  
  lifecycle {
    create_before_destroy = true
  }
}

# HTTPS Listener
resource "aws_lb_listener" "app_https" {
  load_balancer_arn = aws_lb.main.arn
  port              = "443"
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS-1-2-2017-01"
  certificate_arn   = aws_acm_certificate.main.arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }

  tags = merge(local.common_tags, {
    Name = "${var.project_name}-${local.environment}-app-https-listener"
  })
}

# HTTP to HTTPS redirect
resource "aws_lb_listener" "app_redirect" {
  load_balancer_arn = aws_lb.main.arn
  port              = "80"
  protocol          = "HTTP"

  default_action {
    type = "redirect"

    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}