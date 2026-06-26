@echo off
REM deploy-services.bat - Phase 3: Deploy ECS cluster and services (Windows)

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

echo 🚀 Phase 3: Deploying ECS services for %ENVIRONMENT%...

REM Load environment variables from .env file
set ENV_FILE=environments\%ENVIRONMENT%.env
if not exist "%ENV_FILE%" (
    echo ❌ Error: Environment file not found: %ENV_FILE%
    pause
    exit /b 1
)

echo 📝 Loading environment variables from %ENV_FILE%...
for /f "usebackq tokens=1,2 delims==" %%i in ("%ENV_FILE%") do (
    set line=%%i
    REM Skip empty lines and comments
    if not "!line!"=="" if not "!line:~0,1!"=="#" (
        set %%i=%%j
    )
)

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
    pause
    exit /b 1
)

REM Change to terraform directory
cd terraform

REM Initialize Terraform and select workspace
echo 📦 Selecting Terraform workspace...
C:\terraform\terraform.exe workspace select %ENVIRONMENT%

REM Verify images exist in ECR
echo 🔍 Verifying Docker images exist in ECR...
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_app_repository_url') do set APP_REPO_URL=%%i

aws ecr describe-images --repository-name %FULL_PROJECT_NAME%-app --region %AWS_REGION% --query 'imageDetails[?imageDigest!=null]' --output table >nul 2>&1
if errorlevel 1 (
    echo ❌ Error: App image not found in ECR. Make sure Phase 2 completed successfully.
    echo Run: scripts\deploy-shopify.bat %ENVIRONMENT%
    pause
    exit /b 1
)

REM Deploy ECS cluster, task definitions, and services
echo 🏗️  Deploying ECS cluster and services for %ENVIRONMENT%...
C:\terraform\terraform.exe plan -var-file="environments\%ENVIRONMENT%.tfvars" ^
  -var="supabase_url=%SUPABASE_URL%" ^
  -var="supabase_anon_key=%SUPABASE_ANON_KEY%" ^
  -var="supabase_service_role_key=%SUPABASE_SERVICE_ROLE_KEY%" ^
  -var="shopify_api_key=%SHOPIFY_API_KEY%" ^
  -var="shopify_api_secret=%SHOPIFY_API_SECRET%" ^
  -var="database_url=%DATABASE_URL%" ^
  -target="aws_ecs_cluster.main" ^
  -target="aws_ecs_task_definition.app" ^
  -target="aws_ecs_task_definition.redis" ^
  -target="aws_ecs_service.app" ^
  -target="aws_ecs_service.redis" ^
  -target="aws_service_discovery_private_dns_namespace.main" ^
  -target="aws_service_discovery_service.redis" ^
  -target="aws_appautoscaling_target.ecs_target" ^
  -target="aws_appautoscaling_policy.ecs_policy_cpu" ^
  -target="aws_appautoscaling_policy.ecs_policy_memory" ^
  -target="aws_cloudwatch_log_group.app" ^
  -target="aws_cloudwatch_log_group.redis"

REM Ask for confirmation
set /p response="Do you want to proceed with the %ENVIRONMENT% ECS services deployment? (y/n): "
if /i not "%response%"=="y" (
    echo Deployment cancelled.
    pause
    exit /b 0
)

REM Apply ECS services
echo 🚀 Applying ECS services configuration for %ENVIRONMENT%...
C:\terraform\terraform.exe apply -auto-approve -var-file="environments\%ENVIRONMENT%.tfvars" ^
  -var="supabase_url=%SUPABASE_URL%" ^
  -var="supabase_anon_key=%SUPABASE_ANON_KEY%" ^
  -var="supabase_service_role_key=%SUPABASE_SERVICE_ROLE_KEY%" ^
  -var="shopify_api_key=%SHOPIFY_API_KEY%" ^
  -var="shopify_api_secret=%SHOPIFY_API_SECRET%" ^
  -var="database_url=%DATABASE_URL%" ^
  -target="aws_ecs_cluster.main" ^
  -target="aws_ecs_task_definition.app" ^
  -target="aws_ecs_task_definition.redis" ^
  -target="aws_ecs_service.app" ^
  -target="aws_ecs_service.redis" ^
  -target="aws_service_discovery_private_dns_namespace.main" ^
  -target="aws_service_discovery_service.redis" ^
  -target="aws_appautoscaling_target.ecs_target" ^
  -target="aws_appautoscaling_policy.ecs_policy_cpu" ^
  -target="aws_appautoscaling_policy.ecs_policy_memory" ^
  -target="aws_cloudwatch_log_group.app" ^
  -target="aws_cloudwatch_log_group.redis"

REM Get cluster name for service scaling
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecs_cluster_name') do set CLUSTER_NAME=%%i

REM Scale up services now that everything is deployed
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

REM Get application URL from ALB DNS
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw load_balancer_dns') do set APP_URL=https://%%i

cd ..

echo.
echo 🎉 Phase 3 Complete: ECS services deployed successfully for %ENVIRONMENT%!
echo Application URL: %APP_URL%
echo.
echo 📋 Monitoring Commands:
echo   Check logs: aws logs tail /ecs/%FULL_PROJECT_NAME%/app --follow --region %AWS_REGION%
echo   Service status: aws ecs describe-services --cluster %CLUSTER_NAME% --services %FULL_PROJECT_NAME%-app --region %AWS_REGION%
echo.
echo ✅ All phases complete! Your Shopify app should now be running.
echo.

pause