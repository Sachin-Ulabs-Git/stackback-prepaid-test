# outputs.tf - Terraform outputs

output "vpc_id" {
  description = "VPC ID"
  value       = aws_vpc.main.id
}

output "public_subnet_ids" {
  description = "Public subnet IDs"
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "Private subnet IDs"
  value       = aws_subnet.private[*].id
}

output "ecs_cluster_name" {
  description = "ECS Cluster name"
  value       = aws_ecs_cluster.main.name
}

output "ecs_cluster_arn" {
  description = "ECS Cluster ARN"
  value       = aws_ecs_cluster.main.arn
}

output "load_balancer_dns" {
  description = "Load balancer DNS name"
  value       = aws_lb.main.dns_name
}

output "load_balancer_zone_id" {
  description = "Load balancer zone ID"
  value       = aws_lb.main.zone_id
}

output "ecr_app_repository_url" {
  description = "ECR repository URL for app"
  value       = aws_ecr_repository.app.repository_url
}

output "ecr_redis_repository_url" {
  description = "ECR repository URL for Redis"
  value       = aws_ecr_repository.redis.repository_url
}

output "app_service_name" {
  description = "ECS App service name"
  value       = aws_ecs_service.app.name
}

output "redis_service_name" {
  description = "ECS Redis service name"
  value       = aws_ecs_service.redis.name
}

output "cloudwatch_log_group_app" {
  description = "CloudWatch log group for app"
  value       = aws_cloudwatch_log_group.app.name
}

output "cloudwatch_log_group_redis" {
  description = "CloudWatch log group for Redis"
  value       = aws_cloudwatch_log_group.redis.name
}

output "application_url" {
  description = "Application URL"
  value       = "https://stage.stackback.ai"
}

output "certificate_arn" {
  description = "ACM Certificate ARN"
  value       = aws_acm_certificate.main.arn
}

output "certificate_validation_records" {
  description = "Certificate validation DNS records"
  value = {
    for dvo in aws_acm_certificate.main.domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      record = dvo.resource_record_value
      type   = dvo.resource_record_type
    }
  }
}