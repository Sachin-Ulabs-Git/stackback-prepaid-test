@echo off
REM deploy-shopify.bat - Phase 2: Build images and deploy to Shopify (Windows)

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
set AWS_REGION=ap-south-1
set PROJECT_NAME=ulabs-subscription-app
set FULL_PROJECT_NAME=%PROJECT_NAME%-%ENVIRONMENT%

REM Validate environment
if not "%ENVIRONMENT%"=="stage" if not "%ENVIRONMENT%"=="production" (
    echo ❌ Error: Invalid environment '%ENVIRONMENT%'
    echo Available environments: stage, production
    pause
    exit /b 1
)

echo 🐳 Phase 2: Building images and deploying to Shopify for %ENVIRONMENT%...

REM Change to terraform directory to get ALB DNS
cd terraform
C:\terraform\terraform.exe workspace select %ENVIRONMENT%

REM Get ALB DNS name from Terraform output
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw load_balancer_dns') do set ALB_DNS=%%i
if "%ALB_DNS%"=="" (
    echo ❌ Error: Could not get ALB DNS name. Make sure Phase 1 completed successfully.
    pause
    exit /b 1
)

REM Get ECR repository URLs
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_app_repository_url') do set APP_REPO_URL=%%i
for /f "tokens=*" %%i in ('C:\terraform\terraform.exe output -raw ecr_redis_repository_url') do set REDIS_REPO_URL=%%i

cd ..

echo ALB DNS: %ALB_DNS%
echo App Repository: %APP_REPO_URL%

REM Set app URL based on environment
if "%ENVIRONMENT%"=="production" (
    set APP_URL=https://app.stackback.ai
) else (
    set APP_URL=https://stage.stackback.ai
)

echo 📝 Using domain URL for all configurations: %APP_URL%
echo ⚠️  Make sure CNAME record is configured in GoDaddy:
echo    - Type: CNAME
echo    - Name: %ENVIRONMENT%
echo    - Points to: %ALB_DNS%
echo    - shopify.app.toml should use: %APP_URL%
echo.
pause

REM Get AWS Account ID
for /f "tokens=*" %%i in ('aws sts get-caller-identity --query Account --output text') do set AWS_ACCOUNT_ID=%%i

REM Get ECR login token
echo 🔐 Logging in to ECR...
aws ecr get-login-password --region %AWS_REGION% | docker login --username AWS --password-stdin %AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com
if errorlevel 1 (
    echo ❌ ECR login failed!
    pause
    exit /b 1
)

REM Get git commit hash for versioning
for /f "tokens=*" %%i in ('git rev-parse --short HEAD') do set GIT_HASH=%%i

REM Get timestamp
for /f "tokens=2 delims==\" %%i in ('wmic OS Get localdatetime /value') do set datetime=%%i
set TIMESTAMP=%datetime:~0,8%-%datetime:~8,6%

REM Build app image with correct environment variables
echo 🔨 Building app image with SHOPIFY_APP_URL: %APP_URL%
docker build --no-cache -f Dockerfile.prod ^
  --build-arg SHOPIFY_APP_URL=%APP_URL% ^
  --build-arg HOST=0.0.0.0 ^
  --build-arg NODE_ENV=production ^
  -t %FULL_PROJECT_NAME%-app:latest .

if errorlevel 1 (
    echo ❌ Docker build failed!
    pause
    exit /b 1
)

REM Tag and push app image
echo 🚀 Tagging and pushing app image...
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URL%:latest
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URL%:%ENVIRONMENT%-latest
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URL%:%ENVIRONMENT%-%GIT_HASH%
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URL%:%ENVIRONMENT%-%TIMESTAMP%

docker push %APP_REPO_URL%:latest
if errorlevel 1 (
    echo ❌ Failed to push app image!
    pause
    exit /b 1
)
docker push %APP_REPO_URL%:%ENVIRONMENT%-latest
docker push %APP_REPO_URL%:%ENVIRONMENT%-%GIT_HASH%
docker push %APP_REPO_URL%:%ENVIRONMENT%-%TIMESTAMP%

REM Build and push Redis image
echo 🔨 Building and pushing Redis image...
docker pull redis:7-alpine
docker tag redis:7-alpine %REDIS_REPO_URL%:latest
docker tag redis:7-alpine %REDIS_REPO_URL%:%ENVIRONMENT%-latest
docker push %REDIS_REPO_URL%:latest
docker push %REDIS_REPO_URL%:%ENVIRONMENT%-latest

REM Deploy to Shopify
echo 📱 Deploying app to Shopify...
shopify app deploy

echo.
echo ✅ Phase 2 Complete: Images built and ready for Shopify deployment!
echo App URL configured: %APP_URL%
echo Images pushed to ECR successfully.
echo.
echo 📋 Next Steps:
echo 1. Verify %APP_URL% resolves to %ALB_DNS%
echo 2. Run: shopify app deploy (manually for now)
echo 3. Run: scripts\deploy-services.bat %ENVIRONMENT%
echo.

pause