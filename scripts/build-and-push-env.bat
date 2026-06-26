@echo off
REM build-and-push-env.bat - Environment-specific build and push script (Windows)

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

REM Get AWS Account ID
for /f "tokens=*" %%i in ('aws sts get-caller-identity --query Account --output text') do set AWS_ACCOUNT_ID=%%i

REM ECR repository URLs
set APP_REPO_URI=%AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com/%FULL_PROJECT_NAME%-app
set REDIS_REPO_URI=%AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com/%FULL_PROJECT_NAME%-redis

REM Get ECR login token
echo Logging in to ECR...
aws ecr get-login-password --region %AWS_REGION% | docker login --username AWS --password-stdin %AWS_ACCOUNT_ID%.dkr.ecr.%AWS_REGION%.amazonaws.com
if errorlevel 1 (
    echo ❌ ECR login failed!
    pause
    exit /b 1
)

REM Get git commit hash for versioning
for /f "tokens=*" %%i in ('git rev-parse --short HEAD') do set GIT_HASH=%%i

REM Get timestamp
for /f "tokens=2 delims==" %%i in ('wmic OS Get localdatetime /value') do set datetime=%%i
set TIMESTAMP=%datetime:~0,8%-%datetime:~8,6%

REM Build and push app image
echo Building and pushing app image for %ENVIRONMENT%...
docker build --no-cache -f Dockerfile.prod -t %FULL_PROJECT_NAME%-app:latest .
if errorlevel 1 (
    echo ❌ Docker build failed!
    pause
    exit /b 1
)

REM Tag with multiple versions
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URI%:latest
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URI%:%ENVIRONMENT%-latest
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URI%:%ENVIRONMENT%-%GIT_HASH%
docker tag %FULL_PROJECT_NAME%-app:latest %APP_REPO_URI%:%ENVIRONMENT%-%TIMESTAMP%

REM Push all tags
echo Pushing images to ECR...
docker push %APP_REPO_URI%:latest
if errorlevel 1 (
    echo ❌ Failed to push latest tag!
    pause
    exit /b 1
)
docker push %APP_REPO_URI%:%ENVIRONMENT%-latest
docker push %APP_REPO_URI%:%ENVIRONMENT%-%GIT_HASH%
docker push %APP_REPO_URI%:%ENVIRONMENT%-%TIMESTAMP%

REM Build and push Redis image (using official Redis with environment-specific tag)
echo Building and pushing Redis image for %ENVIRONMENT%...
docker pull redis:7-alpine
docker tag redis:7-alpine %REDIS_REPO_URI%:latest
docker tag redis:7-alpine %REDIS_REPO_URI%:%ENVIRONMENT%-latest
docker push %REDIS_REPO_URI%:latest
docker push %REDIS_REPO_URI%:%ENVIRONMENT%-latest

echo ✅ All images pushed successfully for %ENVIRONMENT%!
echo App image tags:
echo   - %APP_REPO_URI%:latest
echo   - %APP_REPO_URI%:%ENVIRONMENT%-latest
echo   - %APP_REPO_URI%:%ENVIRONMENT%-%GIT_HASH%
echo   - %APP_REPO_URI%:%ENVIRONMENT%-%TIMESTAMP%
echo Redis image tags:
echo   - %REDIS_REPO_URI%:latest
echo   - %REDIS_REPO_URI%:%ENVIRONMENT%-latest

pause