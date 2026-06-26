@echo off
REM deploy-env.bat - Environment-specific deployment script for ECS Fargate (Windows)

setlocal enabledelayedexpansion

REM Check if environment is provided
if "%1"=="" (
    echo ❌ Error: Environment not specified!
    echo Usage: %0 ^<environment^>
    echo Available environments: stage, production
    pause
    exit /b 1
)

set ENVIRONMENT=%1
set PROJECT_NAME=ulabs-subscription-app
set AWS_REGION=ap-south-1
set FULL_PROJECT_NAME=%PROJECT_NAME%-%ENVIRONMENT%

REM Validate environment
if not "%ENVIRONMENT%"=="stage" if not "%ENVIRONMENT%"=="production" (
    echo ❌ Error: Invalid environment '%ENVIRONMENT%'
    echo Available environments: stage, production
    pause
    exit /b 1
)

echo 🚀 Starting deployment for %FULL_PROJECT_NAME%...

REM Check if environment variables are set
set missing_vars=
if "%SUPABASE_URL%"=="" set missing_vars=%missing_vars% SUPABASE_URL
if "%SUPABASE_ANON_KEY%"=="" set missing_vars=%missing_vars% SUPABASE_ANON_KEY
if "%SUPABASE_SERVICE_ROLE_KEY%"=="" set missing_vars=%missing_vars% SUPABASE_SERVICE_ROLE_KEY
if "%SHOPIFY_API_KEY%"=="" set missing_vars=%missing_vars% SHOPIFY_API_KEY
if "%SHOPIFY_API_SECRET%"=="" set missing_vars=%missing_vars% SHOPIFY_API_SECRET
if "%DATABASE_URL%"=="" set missing_vars=%missing_vars% DATABASE_URL

if not "%missing_vars%"=="" (
    echo ❌ Error: Missing required environment variables:
    echo %missing_vars%
    echo.
    echo Set them as environment variables before running this script.
    echo Example:
    echo   set SUPABASE_URL=https://your-project.supabase.co
    echo   set SUPABASE_ANON_KEY=your-anon-key
    echo   etc...
    pause
    exit /b 1
)

REM Check if environment tfvars file exists
set TFVARS_FILE=terraform\environments\%ENVIRONMENT%.tfvars
if not exist "%TFVARS_FILE%" (
    echo ❌ Error: Environment configuration file not found: %TFVARS_FILE%
    pause
    exit /b 1
)

REM Change to terraform directory
cd terraform

REM Initialize Terraform
echo 📦 Initializing Terraform...
C:\terraform\terraform.exe init

REM Select or create workspace for environment isolation
echo 🔧 Setting up Terraform workspace for %ENVIRONMENT%...
C:\terraform\terraform.exe workspace select %ENVIRONMENT% 2>nul || C:\terraform\terraform.exe workspace new %ENVIRONMENT%

REM Plan the deployment
echo 🔍 Planning Terraform deployment for %ENVIRONMENT%...
C:\terraform\terraform.exe plan -var-file="environments\%ENVIRONMENT%.tfvars" ^
  -var="supabase_url=%SUPABASE_URL%" ^
  -var="supabase_anon_key=%SUPABASE_ANON_KEY%" ^
  -var="supabase_service_role_key=%SUPABASE_SERVICE_ROLE_KEY%" ^
  -var="shopify_api_key=%SHOPIFY_API_KEY%" ^
  -var="shopify_api_secret=%SHOPIFY_API_SECRET%" ^
  -var="database_url=%DATABASE_URL%"

REM Ask for confirmation
set /p response="Do you want to proceed with the %ENVIRONMENT% deployment? (y/n): "
if /i not "%response%"=="y" (
    echo Deployment cancelled.
    pause
    exit /b 0
)

REM Apply Terraform
echo 🏗️  Applying Terraform configuration for %ENVIRONMENT%...
C:\terraform\terraform.exe apply -auto-approve -var-file="environments\%ENVIRONMENT%.tfvars" ^
  -var="supabase_url=%SUPABASE_URL%" ^
  -var="supabase_anon_key=%SUPABASE_ANON_KEY%" ^
  -var="supabase_service_role_key=%SUPABASE_SERVICE_ROLE_KEY%" ^
  -var="shopify_api_key=%SHOPIFY_API_KEY%" ^
  -var="shopify_api_secret=%SHOPIFY_API_SECRET%" ^
  -var="database_url=%DATABASE_URL%"

REM Get ECR repository URLs and cluster name from Terraform output
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_app_repository_url') do set APP_REPO_URL=%%i
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_redis_repository_url') do set REDIS_REPO_URL=%%i
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecs_cluster_name') do set CLUSTER_NAME=%%i

echo ✅ Infrastructure created successfully!
echo App ECR Repository: %APP_REPO_URL%
echo Redis ECR Repository: %REDIS_REPO_URL%

REM Go back to project root
cd ..

REM Build and push Docker images with environment tag
echo 🐳 Building and pushing Docker images for %ENVIRONMENT%...
call scripts\build-and-push-env.bat %ENVIRONMENT%

REM Scale up ECS services now that images are available
echo 🔄 Scaling up ECS services for %ENVIRONMENT%...
aws ecs update-service --cluster %CLUSTER_NAME% --service %FULL_PROJECT_NAME%-redis --desired-count 1 --region %AWS_REGION%
if errorlevel 1 (
    echo ❌ Failed to scale up Redis service
    pause
    exit /b 1
)

aws ecs update-service --cluster %CLUSTER_NAME% --service %FULL_PROJECT_NAME%-app --desired-count 1 --region %AWS_REGION%
if errorlevel 1 (
    echo ❌ Failed to scale up App service
    pause
    exit /b 1
)

REM Wait for services to stabilize
echo ⏳ Waiting for services to stabilize...
aws ecs wait services-stable --cluster %CLUSTER_NAME% --services %FULL_PROJECT_NAME%-redis --region %AWS_REGION%
if errorlevel 1 (
    echo ❌ Redis service failed to stabilize
    pause
    exit /b 1
)

aws ecs wait services-stable --cluster %CLUSTER_NAME% --services %FULL_PROJECT_NAME%-app --region %AWS_REGION%
if errorlevel 1 (
    echo ❌ App service failed to stabilize
    pause
    exit /b 1
)

REM Get application URL
cd terraform
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw application_url') do set APP_URL=%%i
cd ..

echo.
echo 🎉 Deployment completed successfully for %ENVIRONMENT%!
echo Application URL: %APP_URL%
echo.
echo To check logs:
echo   aws logs tail /ecs/%FULL_PROJECT_NAME%/app --follow --region %AWS_REGION%
echo   aws logs tail /ecs/%FULL_PROJECT_NAME%/redis --follow --region %AWS_REGION%
echo.
echo To check service status:
echo   aws ecs describe-services --cluster %CLUSTER_NAME% --services %FULL_PROJECT_NAME%-app --region %AWS_REGION%

pause