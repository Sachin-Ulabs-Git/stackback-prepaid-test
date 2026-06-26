# vpc_endpoints.tf - VPC Endpoints to bypass NAT Gateway for AWS service traffic
#
# Without VPC endpoints, every call from a private-subnet ECS task to an AWS
# service (S3, ECR, CloudWatch Logs, SSM, SES, etc.) traverses the NAT Gateway
# at $0.045/GB. VPC endpoints create a private route from the VPC directly to
# the AWS service, bypassing NAT entirely.
#
# Two endpoint types:
#   - Gateway endpoint (S3, DynamoDB only): FREE, just adds a route to the
#     private route tables. No ENIs, no hourly charge.
#   - Interface endpoint (everything else): ~$7.30/mo per endpoint per AZ +
#     $0.01/GB. Creates ENIs in each subnet with private DNS.
#
# Starting set:
#   - S3 gateway: free, immediate savings on ECR image layer pulls (ECR stores
#     image blobs in S3 under the hood) and CloudWatch Logs S3 archival
#   - CloudWatch Logs interface: ~$15/mo, breaks even at ~330 GB/mo of log
#     traffic. Cheap insurance against log volume growth.
#
# Add more interface endpoints (ECR API, ECR DKR, SSM, SES) later when traffic
# justifies the math.

# ==========================================
# S3 GATEWAY ENDPOINT (FREE)
# ==========================================

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = aws_route_table.private[*].id

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-s3-endpoint"
  })
}

# ==========================================
# SHARED SECURITY GROUP FOR INTERFACE ENDPOINTS
# ==========================================
# All interface endpoints share this SG. It allows HTTPS (443) from the app SG
# only — only the ECS app tasks should be able to reach AWS service endpoints
# inside the VPC.

resource "aws_security_group" "vpc_endpoints" {
  name_prefix = "${var.project_name}-${local.environment}-vpce-"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "HTTPS from app"
    from_port       = 443
    to_port         = 443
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
    Name = "${var.project_name}-${local.environment}-vpce-sg"
  })

  lifecycle {
    create_before_destroy = true
  }
}

# ==========================================
# CLOUDWATCH LOGS INTERFACE ENDPOINT
# ==========================================
# private_dns_enabled = true makes logs.<region>.amazonaws.com resolve to the
# private IP from inside the VPC, so the existing AWS SDK calls (already used
# by the ECS log driver) automatically use the endpoint without any code or
# config changes.

resource "aws_vpc_endpoint" "cloudwatch_logs" {
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${var.aws_region}.logs"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = aws_subnet.private[*].id
  security_group_ids  = [aws_security_group.vpc_endpoints.id]
  private_dns_enabled = true

  tags = merge(local.common_tags, {
    Name = "${local.full_project_name}-cloudwatch-logs-endpoint"
  })
}
