#!/bin/bash

# deploy.sh - Complete deployment script for ECS Fargate

set -e

# Configuration
PROJECT_NAME="ulabs-subscription-app"
AWS_REGION="ap-south-1"

echo "🚀 Starting deployment for ${PROJECT_NAME}..."

# Check if terraform.tfvars exists
if [ ! -f "terraform/terraform.tfvars" ]; then
    echo "❌ Error: terraform/terraform.tfvars not found!"
    echo "Please copy terraform/terraform.tfvars.example to terraform/terraform.tfvars and fill in your values."
    exit 1
fi

# Change to terraform directory
cd terraform

# Initialize Terraform
echo "📦 Initializing Terraform..."
terraform init

# Plan the deployment
echo "🔍 Planning Terraform deployment..."
terraform plan

# Ask for confirmation
echo "Do you want to proceed with the deployment? (y/n)"
read -r response
if [[ "$response" != "y" && "$response" != "Y" ]]; then
    echo "Deployment cancelled."
    exit 0
fi

# Apply Terraform
echo "🏗️  Applying Terraform configuration..."
terraform apply -auto-approve

# Get ECR repository URLs from Terraform output
APP_REPO_URL=$(terraform output -raw ecr_app_repository_url)
REDIS_REPO_URL=$(terraform output -raw ecr_redis_repository_url)

echo "✅ Infrastructure created successfully!"
echo "App ECR Repository: ${APP_REPO_URL}"
echo "Redis ECR Repository: ${REDIS_REPO_URL}"

# Go back to project root
cd ..

# Build and push Docker images
echo "🐳 Building and pushing Docker images..."
./scripts/build-and-push.sh

# Force new deployment of ECS services
echo "🔄 Updating ECS services..."
aws ecs update-service \
    --cluster ${PROJECT_NAME} \
    --service ${PROJECT_NAME}-redis \
    --force-new-deployment \
    --region ${AWS_REGION}

aws ecs update-service \
    --cluster ${PROJECT_NAME} \
    --service ${PROJECT_NAME}-app \
    --force-new-deployment \
    --region ${AWS_REGION}

# Wait for services to stabilize
echo "⏳ Waiting for services to stabilize..."
aws ecs wait services-stable \
    --cluster ${PROJECT_NAME} \
    --services ${PROJECT_NAME}-redis \
    --region ${AWS_REGION}

aws ecs wait services-stable \
    --cluster ${PROJECT_NAME} \
    --services ${PROJECT_NAME}-app \
    --region ${AWS_REGION}

# Get application URL
cd terraform
APP_URL=$(terraform output -raw application_url)
cd ..

echo ""
echo "🎉 Deployment completed successfully!"
echo "Application URL: ${APP_URL}"
echo ""
echo "To check logs:"
echo "  aws logs tail /ecs/${PROJECT_NAME}/app --follow --region ${AWS_REGION}"
echo "  aws logs tail /ecs/${PROJECT_NAME}/redis --follow --region ${AWS_REGION}"
echo ""
echo "To check service status:"
echo "  aws ecs describe-services --cluster ${PROJECT_NAME} --services ${PROJECT_NAME}-app --region ${AWS_REGION}"