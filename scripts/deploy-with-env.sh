#!/bin/bash

# Enhanced deployment script with environment management
# Usage: ./scripts/deploy-with-env.sh --env=stage|production [--skip-build]

set -e

# Default values
ENVIRONMENT=""
SKIP_BUILD=false
AWS_REGION="ap-south-1"
AWS_ACCOUNT_ID="415529767369"
PROJECT_NAME="ulabs-subscription-app"

# Parse command line arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --env=*)
      ENVIRONMENT="${1#*=}"
      shift
      ;;
    --skip-build)
      SKIP_BUILD=true
      shift
      ;;
    -h|--help)
      echo "Usage: $0 --env=<environment> [--skip-build]"
      echo "Environments: stage, production"
      echo "Options:"
      echo "  --skip-build    Skip Docker build and ECR push"
      echo "  --help          Show this help"
      exit 0
      ;;
    *)
      echo "Unknown option $1"
      exit 1
      ;;
  esac
done

# Validate environment
if [[ -z "$ENVIRONMENT" ]]; then
  echo "Error: Environment is required. Use --env=stage|production"
  exit 1
fi

if [[ ! "$ENVIRONMENT" =~ ^(stage|production)$ ]]; then
  echo "Error: Invalid environment. Must be stage or production"
  exit 1
fi

echo "🚀 Deploying to $ENVIRONMENT environment..."

# Load environment variables from file
ENV_FILE="environments/${ENVIRONMENT}.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: Environment file $ENV_FILE not found"
  exit 1
fi

echo "📝 Loading environment variables from $ENV_FILE"
source "$ENV_FILE"

# Extract values for Terraform (convert to Terraform variables)
TF_VARS=(
  "-var=environment=$ENVIRONMENT"
  "-var=supabase_url=$SUPABASE_URL"
  "-var=supabase_anon_key=$SUPABASE_ANON_KEY"
  "-var=supabase_service_role_key=$SUPABASE_SERVICE_ROLE_KEY"
  "-var=shopify_api_key=$SHOPIFY_API_KEY"
  "-var=shopify_api_secret=$SHOPIFY_API_SECRET"
  "-var=database_url=$DATABASE_URL"
  "-var=shopify_app_title=$SHOPIFY_APP_TITLE"
)

# Docker build and push
if [[ "$SKIP_BUILD" != "true" ]]; then
  echo "🐳 Building and pushing Docker image..."
  
  # Get git commit hash
  GIT_HASH=$(git rev-parse --short HEAD)
  
  # ECR login
  aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com
  
  # Build image
  docker build -t stackback-app:$GIT_HASH -f Dockerfile.prod .
  
  # Tag and push
  ECR_URI="$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/ulabs-subscription-app-$ENVIRONMENT-app"
  docker tag stackback-app:$GIT_HASH $ECR_URI:latest
  docker tag stackback-app:$GIT_HASH $ECR_URI:$GIT_HASH
  
  docker push $ECR_URI:latest
  docker push $ECR_URI:$GIT_HASH
  echo "✅ Image pushed to $ECR_URI:latest"
fi

# Terraform deployment
echo "🏗️  Updating infrastructure with Terraform..."

cd terraform
terraform workspace select $ENVIRONMENT || terraform workspace new $ENVIRONMENT

# Update task definition with new environment variables
terraform apply -target=aws_ecs_task_definition.app -auto-approve "${TF_VARS[@]}"

# Force ECS service update
echo "🔄 Triggering ECS service update..."
CLUSTER_NAME="ulabs-subscription-app"
SERVICE_NAME="ulabs-subscription-app-$ENVIRONMENT-app"

aws ecs update-service \
  --cluster $CLUSTER_NAME \
  --service $SERVICE_NAME \
  --force-new-deployment

echo "✅ Deployment initiated. Monitor progress with:"
echo "aws ecs describe-services --cluster $CLUSTER_NAME --services $SERVICE_NAME --query 'services[0].deployments'"

cd ..
echo "🎉 Deployment to $ENVIRONMENT completed!"