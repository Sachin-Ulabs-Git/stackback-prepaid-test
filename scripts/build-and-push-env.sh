#!/bin/bash

# build-and-push-env.sh - Environment-specific build and push script

set -e

# Check if environment is provided
if [ -z "$1" ]; then
    echo "❌ Error: Environment not specified!"
    echo "Usage: $0 <environment>"
    echo "Available environments: stage, production"
    exit 1
fi

ENVIRONMENT=$1
AWS_REGION="ap-south-1"
PROJECT_NAME="ulabs-subscription-app"
FULL_PROJECT_NAME="${PROJECT_NAME}-${ENVIRONMENT}"
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# Validate environment
if [[ "$ENVIRONMENT" != "stage" && "$ENVIRONMENT" != "production" ]]; then
    echo "❌ Error: Invalid environment '$ENVIRONMENT'"
    echo "Available environments: stage, production"
    exit 1
fi

# ECR repository URLs
APP_REPO_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${FULL_PROJECT_NAME}-app"
REDIS_REPO_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${FULL_PROJECT_NAME}-redis"

# Get ECR login token
echo "Logging in to ECR..."
aws ecr get-login-password --region ${AWS_REGION} | docker login --username AWS --password-stdin ${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com

# Get git commit hash for versioning
GIT_HASH=$(git rev-parse --short HEAD)
TIMESTAMP=$(date +%Y%m%d-%H%M%S)

# Build and push app image
echo "Building and pushing app image for ${ENVIRONMENT}..."
docker build -f Dockerfile.prod -t ${FULL_PROJECT_NAME}-app:latest .

# Tag with multiple versions
docker tag ${FULL_PROJECT_NAME}-app:latest ${APP_REPO_URI}:latest
docker tag ${FULL_PROJECT_NAME}-app:latest ${APP_REPO_URI}:${ENVIRONMENT}-latest
docker tag ${FULL_PROJECT_NAME}-app:latest ${APP_REPO_URI}:${ENVIRONMENT}-${GIT_HASH}
docker tag ${FULL_PROJECT_NAME}-app:latest ${APP_REPO_URI}:${ENVIRONMENT}-${TIMESTAMP}

# Push all tags
docker push ${APP_REPO_URI}:latest
docker push ${APP_REPO_URI}:${ENVIRONMENT}-latest
docker push ${APP_REPO_URI}:${ENVIRONMENT}-${GIT_HASH}
docker push ${APP_REPO_URI}:${ENVIRONMENT}-${TIMESTAMP}

# Build and push Redis image (using official Redis with environment-specific tag)
echo "Building and pushing Redis image for ${ENVIRONMENT}..."
docker pull redis:7-alpine
docker tag redis:7-alpine ${REDIS_REPO_URI}:latest
docker tag redis:7-alpine ${REDIS_REPO_URI}:${ENVIRONMENT}-latest
docker push ${REDIS_REPO_URI}:latest
docker push ${REDIS_REPO_URI}:${ENVIRONMENT}-latest

echo "✅ All images pushed successfully for ${ENVIRONMENT}!"
echo "App image tags:"
echo "  - ${APP_REPO_URI}:latest"
echo "  - ${APP_REPO_URI}:${ENVIRONMENT}-latest"
echo "  - ${APP_REPO_URI}:${ENVIRONMENT}-${GIT_HASH}"
echo "  - ${APP_REPO_URI}:${ENVIRONMENT}-${TIMESTAMP}"
echo "Redis image tags:"
echo "  - ${REDIS_REPO_URI}:latest"
echo "  - ${REDIS_REPO_URI}:${ENVIRONMENT}-latest"