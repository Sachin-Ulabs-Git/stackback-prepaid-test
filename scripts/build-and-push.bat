@echo off
REM build-and-push.bat - Windows batch script to build and push Docker images to ECR

setlocal enabledelayedexpansion

REM Configuration
set AWS_REGION=ap-south-1
set PROJECT_NAME=ulabs-subscription-app

REM Get AWS Account ID
for /f "tokens=*" %%i in ('aws sts get-caller-identity --query Account --output text') do set AWS_ACCOUNT_ID=%%i

REM ECR repository URLs
set APP_REPO_URI=%AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com/%PROJECT_NAME%-app
set REDIS_REPO_URI=%AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com/%PROJECT_NAME%-redis

REM Get ECR login token
echo Logging in to ECR...
for /f "tokens=*" %%i in ('aws ecr get-login-password --region %AWS_REGION%') do (
    echo %%i | docker login --username AWS --password-stdin %AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com
)

REM Get git commit hash
for /f "tokens=*" %%i in ('git rev-parse --short HEAD') do set GIT_HASH=%%i

REM Build and push app image
echo Building and pushing app image...
docker build -f Dockerfile.prod -t %PROJECT_NAME%-app:latest .
docker tag %PROJECT_NAME%-app:latest %APP_REPO_URI%:latest
docker tag %PROJECT_NAME%-app:latest %APP_REPO_URI%:%GIT_HASH%
docker push %APP_REPO_URI%:latest
docker push %APP_REPO_URI%:%GIT_HASH%

REM Build and push Redis image (using official Redis with custom config)
echo Building and pushing Redis image...
docker pull redis:7-alpine
docker tag redis:7-alpine %REDIS_REPO_URI%:latest
docker push %REDIS_REPO_URI%:latest

echo.
echo ✅ All images pushed successfully!
echo App image: %APP_REPO_URI%:latest
echo Redis image: %REDIS_REPO_URI%:latest

pause