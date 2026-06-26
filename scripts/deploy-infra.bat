@echo off
REM deploy-infra.bat - Phase 1: Deploy core infrastructure only (Windows)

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

echo 🏗️  Phase 1: Deploying infrastructure for %FULL_PROJECT_NAME%...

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
    echo.
    echo Set them as environment variables before running this script.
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

REM Create infrastructure-only tfvars with ECS services disabled
echo 🔍 Planning infrastructure deployment for %ENVIRONMENT%...
C:\terraform\terraform.exe plan -var-file="environments\%ENVIRONMENT%.tfvars" ^
  -var="supabase_url=%SUPABASE_URL%" ^
  -var="supabase_anon_key=%SUPABASE_ANON_KEY%" ^
  -var="supabase_service_role_key=%SUPABASE_SERVICE_ROLE_KEY%" ^
  -var="shopify_api_key=%SHOPIFY_API_KEY%" ^
  -var="shopify_api_secret=%SHOPIFY_API_SECRET%" ^
  -var="database_url=%DATABASE_URL%" ^
  -target="aws_vpc.main" ^
  -target="aws_subnet.public" ^
  -target="aws_subnet.private" ^
  -target="aws_internet_gateway.main" ^
  -target="aws_route_table.public" ^
  -target="aws_route_table.private" ^
  -target="aws_nat_gateway.main" ^
  -target="aws_lb.main" ^
  -target="aws_lb_target_group.app" ^
  -target="aws_lb_listener.app_https" ^
  -target="aws_acm_certificate.main" ^
  -target="aws_route53_record.main" ^
  -target="aws_ecr_repository.app" ^
  -target="aws_ecr_repository.redis" ^
  -target="aws_ssm_parameter.supabase_url" ^
  -target="aws_ssm_parameter.supabase_anon_key" ^
  -target="aws_ssm_parameter.supabase_service_role_key" ^
  -target="aws_ssm_parameter.shopify_api_key" ^
  -target="aws_ssm_parameter.shopify_api_secret" ^
  -target="aws_ssm_parameter.database_url" ^
  -target="aws_iam_role.ecs_task_execution_role" ^
  -target="aws_iam_role.ecs_task_role" ^
  -target="aws_iam_role_policy_attachment.ecs_task_execution_role_policy" ^
  -target="aws_iam_role_policy.ecs_task_execution_ssm" ^
  -target="aws_security_group.alb" ^
  -target="aws_security_group.ecs_app" ^
  -target="aws_security_group.ecs_redis" ^
  -target="aws_route_table_association.public" ^
  -target="aws_route_table_association.private" ^
  -target="aws_eip.nat"

REM Ask for confirmation
set /p response="Do you want to proceed with the %ENVIRONMENT% infrastructure deployment? (y/n): "
if /i not "%response%"=="y" (
    echo Deployment cancelled.
    pause
    exit /b 0
)

REM Apply Infrastructure Only
echo 🏗️  Applying infrastructure configuration for %ENVIRONMENT%...
C:\terraform\terraform.exe apply -auto-approve -var-file="environments\%ENVIRONMENT%.tfvars" ^
  -var="supabase_url=%SUPABASE_URL%" ^
  -var="supabase_anon_key=%SUPABASE_ANON_KEY%" ^
  -var="supabase_service_role_key=%SUPABASE_SERVICE_ROLE_KEY%" ^
  -var="shopify_api_key=%SHOPIFY_API_KEY%" ^
  -var="shopify_api_secret=%SHOPIFY_API_SECRET%" ^
  -var="database_url=%DATABASE_URL%" ^
  -target="aws_vpc.main" ^
  -target="aws_subnet.public" ^
  -target="aws_subnet.private" ^
  -target="aws_internet_gateway.main" ^
  -target="aws_route_table.public" ^
  -target="aws_route_table.private" ^
  -target="aws_nat_gateway.main" ^
  -target="aws_lb.main" ^
  -target="aws_lb_target_group.app" ^
  -target="aws_lb_listener.app_https" ^
  -target="aws_acm_certificate.main" ^
  -target="aws_route53_record.main" ^
  -target="aws_ecr_repository.app" ^
  -target="aws_ecr_repository.redis" ^
  -target="aws_ssm_parameter.supabase_url" ^
  -target="aws_ssm_parameter.supabase_anon_key" ^
  -target="aws_ssm_parameter.supabase_service_role_key" ^
  -target="aws_ssm_parameter.shopify_api_key" ^
  -target="aws_ssm_parameter.shopify_api_secret" ^
  -target="aws_ssm_parameter.database_url" ^
  -target="aws_iam_role.ecs_task_execution_role" ^
  -target="aws_iam_role.ecs_task_role" ^
  -target="aws_iam_role_policy_attachment.ecs_task_execution_role_policy" ^
  -target="aws_iam_role_policy.ecs_task_execution_ssm" ^
  -target="aws_security_group.alb" ^
  -target="aws_security_group.ecs_app" ^
  -target="aws_security_group.ecs_redis" ^
  -target="aws_route_table_association.public" ^
  -target="aws_route_table_association.private" ^
  -target="aws_eip.nat"

REM Get ALB DNS name
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw load_balancer_dns') do set ALB_DNS=%%i

REM Go back to project root
cd ..

echo.
echo ✅ Phase 1 Complete: Infrastructure deployed successfully for %ENVIRONMENT%!
echo ALB DNS Name: %ALB_DNS%
echo.
echo 📋 Next Steps:
if "%ENVIRONMENT%"=="production" (
    echo 1. Add DNS A record: app.stackback.ai → %ALB_DNS%
) else (
    echo 1. Add DNS A record: %ENVIRONMENT%.stackback.ai → %ALB_DNS%
)
echo 2. Add certificate validation CNAME record (check Terraform output)
echo 3. Run: scripts\deploy-shopify.bat %ENVIRONMENT%
echo.

pause