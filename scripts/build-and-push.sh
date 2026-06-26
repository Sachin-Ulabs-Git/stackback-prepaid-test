#!/bin/bash

# build-and-push.sh - Build and push Docker images to ECR

set -e

# Configuration
AWS_REGION="ap-south-1"
PROJECT_NAME="ulabs-subscription-app"
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# ECR repository URLs
APP_REPO_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${PROJECT_NAME}-app"
REDIS_REPO_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${PROJECT_NAME}-redis"

# Get ECR login token
echo "Logging in to ECR..."
aws ecr get-login-password --region ${AWS_REGION} | docker login --username AWS --password-stdin ${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com

# Build and push app image
echo "Building and pushing app image..."
docker build -f Dockerfile.prod -t ${PROJECT_NAME}-app:latest .
docker tag ${PROJECT_NAME}-app:latest ${APP_REPO_URI}:latest
docker tag ${PROJECT_NAME}-app:latest ${APP_REPO_URI}:$(git rev-parse --short HEAD)
docker push ${APP_REPO_URI}:latest
docker push ${APP_REPO_URI}:$(git rev-parse --short HEAD)

# Build and push Redis image (using official Redis with custom config)
echo "Building and pushing Redis image..."
docker pull redis:7-alpine
docker tag redis:7-alpine ${REDIS_REPO_URI}:latest
docker push ${REDIS_REPO_URI}:latest

echo "✅ All images pushed successfully!"
echo "App image: ${APP_REPO_URI}:latest"
echo "Redis image: ${REDIS_REPO_URI}:latest"