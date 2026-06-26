@echo off
REM deploy.bat - Complete deployment script for ECS Fargate (Windows)

setlocal enabledelayedexpansion

REM Configuration
set PROJECT_NAME=ulabs-subscription-app
set AWS_REGION=ap-south-1

echo 🚀 Starting deployment for %PROJECT_NAME%...

REM Check if terraform.tfvars exists
if not exist "terraform\terraform.tfvars" (
    echo ❌ Error: terraform\terraform.tfvars not found!
    echo Please copy terraform\terraform.tfvars.example to terraform\terraform.tfvars and fill in your values.
    pause
    exit /b 1
)

REM Change to terraform directory
cd terraform

REM Initialize Terraform
echo 📦 Initializing Terraform...
C:\terraform\terraform.exe init

REM Plan the deployment
echo 🔍 Planning Terraform deployment...
C:\terraform\terraform.exe plan

REM Ask for confirmation
set /p response="Do you want to proceed with the deployment? (y/n): "
if /i not "%response%"=="y" (
    echo Deployment cancelled.
    pause
    exit /b 0
)

REM Apply Terraform
echo 🏗️  Applying Terraform configuration...
C:\terraform\terraform.exe apply -auto-approve

REM Get ECR repository URLs from Terraform output
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_app_repository_url') do set APP_REPO_URL=%%i
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_redis_repository_url') do set REDIS_REPO_URL=%%i

echo ✅ Infrastructure created successfully!
echo App ECR Repository: %APP_REPO_URL%
echo Redis ECR Repository: %REDIS_REPO_URL%

REM Go back to project root
cd ..

REM Build and push Docker images
echo 🐳 Building and pushing Docker images...
call scripts\build-and-push.bat

REM Force new deployment of ECS services
echo 🔄 Updating ECS services...
aws ecs update-service --cluster %PROJECT_NAME% --service %PROJECT_NAME%-redis --force-new-deployment --region %AWS_REGION%
aws ecs update-service --cluster %PROJECT_NAME% --service %PROJECT_NAME%-app --force-new-deployment --region %AWS_REGION%

REM Wait for services to stabilize
echo ⏳ Waiting for services to stabilize...
aws ecs wait services-stable --cluster %PROJECT_NAME% --services %PROJECT_NAME%-redis --region %AWS_REGION%
aws ecs wait services-stable --cluster %PROJECT_NAME% --services %PROJECT_NAME%-app --region %AWS_REGION%

REM Get application URL
cd terraform
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw application_url') do set APP_URL=%%i
cd ..

echo.
echo 🎉 Deployment completed successfully!
echo Application URL: %APP_URL%
echo.
echo To check logs:
echo   aws logs tail /ecs/%PROJECT_NAME%/app --follow --region %AWS_REGION%
echo   aws logs tail /ecs/%PROJECT_NAME%/redis --follow --region %AWS_REGION%
echo.
echo To check service status:
echo   aws ecs describe-services --cluster %PROJECT_NAME% --services %PROJECT_NAME%-app --region %AWS_REGION%

pause