#!/bin/bash

# deploy-env.sh - Environment-specific deployment script for ECS Fargate

set -e

# Check if environment is provided
if [ -z "$1" ]; then
    echo "❌ Error: Environment not specified!"
    echo "Usage: $0 <environment>"
    echo "Available environments: stage, production"
    exit 1
fi

ENVIRONMENT=$1
PROJECT_NAME="ulabs-subscription-app"
AWS_REGION="ap-south-1"
FULL_PROJECT_NAME="${PROJECT_NAME}-${ENVIRONMENT}"

# Validate environment
if [[ "$ENVIRONMENT" != "stage" && "$ENVIRONMENT" != "production" ]]; then
    echo "❌ Error: Invalid environment '$ENVIRONMENT'"
    echo "Available environments: stage, production"
    exit 1
fi

echo "🚀 Starting deployment for ${FULL_PROJECT_NAME}..."

# Check if environment variables are set
required_vars=("SUPABASE_URL" "SUPABASE_ANON_KEY" "SUPABASE_SERVICE_ROLE_KEY" "SHOPIFY_API_KEY" "SHOPIFY_API_SECRET" "DATABASE_URL")
missing_vars=()

for var in "${required_vars[@]}"; do
    if [ -z "${!var}" ]; then
        missing_vars+=("$var")
    fi
done

if [ ${#missing_vars[@]} -ne 0 ]; then
    echo "❌ Error: Missing required environment variables:"
    for var in "${missing_vars[@]}"; do
        echo "  - $var"
    done
    echo ""
    echo "Set them as environment variables or in your CI/CD pipeline."
    exit 1
fi

# Check if environment tfvars file exists
TFVARS_FILE="terraform/environments/${ENVIRONMENT}.tfvars"
if [ ! -f "$TFVARS_FILE" ]; then
    echo "❌ Error: Environment configuration file not found: $TFVARS_FILE"
    exit 1
fi

# Change to terraform directory
cd terraform

# Initialize Terraform
echo "📦 Initializing Terraform..."
terraform init

# Select or create workspace for environment isolation
echo "🔧 Setting up Terraform workspace for ${ENVIRONMENT}..."
terraform workspace select ${ENVIRONMENT} || terraform workspace new ${ENVIRONMENT}

# Plan the deployment
echo "🔍 Planning Terraform deployment for ${ENVIRONMENT}..."
terraform plan -var-file="environments/${ENVIRONMENT}.tfvars"

# Ask for confirmation in interactive mode
if [ -t 0 ]; then
    echo "Do you want to proceed with the ${ENVIRONMENT} deployment? (y/n)"
    read -r response
    if [[ "$response" != "y" && "$response" != "Y" ]]; then
        echo "Deployment cancelled."
        exit 0
    fi
fi

# Apply Terraform
echo "🏗️  Applying Terraform configuration for ${ENVIRONMENT}..."
terraform apply -auto-approve -var-file="environments/${ENVIRONMENT}.tfvars"

# Get ECR repository URLs from Terraform output
APP_REPO_URL=$(terraform output -raw ecr_app_repository_url)
REDIS_REPO_URL=$(terraform output -raw ecr_redis_repository_url)

echo "✅ Infrastructure created successfully!"
echo "App ECR Repository: ${APP_REPO_URL}"
echo "Redis ECR Repository: ${REDIS_REPO_URL}"

# Go back to project root
cd ..

# Build and push Docker images with environment tag
echo "🐳 Building and pushing Docker images for ${ENVIRONMENT}..."
./scripts/build-and-push-env.sh ${ENVIRONMENT}

# Force new deployment of ECS services
echo "🔄 Updating ECS services for ${ENVIRONMENT}..."
aws ecs update-service \
    --cluster ${FULL_PROJECT_NAME} \
    --service ${FULL_PROJECT_NAME}-redis \
    --force-new-deployment \
    --region ${AWS_REGION}

aws ecs update-service \
    --cluster ${FULL_PROJECT_NAME} \
    --service ${FULL_PROJECT_NAME}-app \
    --force-new-deployment \
    --region ${AWS_REGION}

# Wait for services to stabilize
echo "⏳ Waiting for services to stabilize..."
aws ecs wait services-stable \
    --cluster ${FULL_PROJECT_NAME} \
    --services ${FULL_PROJECT_NAME}-redis \
    --region ${AWS_REGION}

aws ecs wait services-stable \
    --cluster ${FULL_PROJECT_NAME} \
    --services ${FULL_PROJECT_NAME}-app \
    --region ${AWS_REGION}

# Get application URL
cd terraform
APP_URL=$(terraform output -raw application_url)
cd ..

echo ""
echo "🎉 Deployment completed successfully for ${ENVIRONMENT}!"
echo "Application URL: ${APP_URL}"
echo ""
echo "To check logs:"
echo "  aws logs tail /ecs/${FULL_PROJECT_NAME}/app --follow --region ${AWS_REGION}"
echo "  aws logs tail /ecs/${FULL_PROJECT_NAME}/redis --follow --region ${AWS_REGION}"
echo ""
echo "To check service status:"
echo "  aws ecs describe-services --cluster ${FULL_PROJECT_NAME} --services ${FULL_PROJECT_NAME}-app --region ${AWS_REGION}"