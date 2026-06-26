# Enhanced deployment script with environment management
# Usage: .\scripts\deploy-with-env.ps1 -Environment stage|production [-SkipBuild]

param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("stage", "production")]
    [string]$Environment,
    
    [switch]$SkipBuild,
    
    [switch]$Help
)

if ($Help) {
    Write-Host "Usage: .\scripts\deploy-with-env.ps1 -Environment <environment> [-SkipBuild]"
    Write-Host "Environments: stage, production"
    Write-Host "Options:"
    Write-Host "  -SkipBuild    Skip Docker build and ECR push"
    Write-Host "  -Help         Show this help"
    exit 0
}

$ErrorActionPreference = "Stop"

# Configuration
$AWS_REGION = "ap-south-1"
$AWS_ACCOUNT_ID = "415529767369"
$PROJECT_NAME = "ulabs-subscription-app"

Write-Host "Deploying to $Environment environment..." -ForegroundColor Green

# Load environment variables from file
$ENV_FILE = "environments\$Environment.env"
if (!(Test-Path $ENV_FILE)) {
    Write-Error "Environment file $ENV_FILE not found"
    exit 1
}

Write-Host "Loading environment variables from $ENV_FILE" -ForegroundColor Yellow

# Read and parse environment file
$envVars = @{}
Get-Content $ENV_FILE | ForEach-Object {
    if ($_ -match '^([^#][^=]+)=(.*)$') {
        $envVars[$matches[1]] = $matches[2]
    }
}

# Set environment variables for current session
$envVars.GetEnumerator() | ForEach-Object {
    Set-Item -Path "env:$($_.Key)" -Value $_.Value
}

# Build Terraform variables array
$TF_VARS = @(
    "-var=environment=$Environment",
    "-var=supabase_url=$($envVars['SUPABASE_URL'])",
    "-var=supabase_anon_key=$($envVars['SUPABASE_ANON_KEY'])",
    "-var=supabase_service_role_key=$($envVars['SUPABASE_SERVICE_ROLE_KEY'])",
    "-var=shopify_api_key=$($envVars['SHOPIFY_API_KEY'])",
    "-var=shopify_api_secret=$($envVars['SHOPIFY_API_SECRET'])",
    "-var=database_url=$($envVars['DATABASE_URL'])",
    "-var=shopify_app_title=$($envVars['SHOPIFY_APP_TITLE'])"
)

# Docker build and push
if (!$SkipBuild) {
    Write-Host "Building and pushing Docker image..." -ForegroundColor Yellow
    
    # Get git commit hash
    $GIT_HASH = (git rev-parse --short HEAD).Trim()
    
    # ECR login
    $loginCmd = aws ecr get-login-password --region $AWS_REGION
    $loginCmd | docker login --username AWS --password-stdin "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"
    
    # Build image
    docker build -t "stackback-app:$GIT_HASH" -f Dockerfile.prod .
    
    # Tag and push
    $ECR_URI = "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/ulabs-subscription-app-$Environment-app"
    docker tag "stackback-app:$GIT_HASH" "$ECR_URI`:latest"
    docker tag "stackback-app:$GIT_HASH" "$ECR_URI`:$GIT_HASH"
    
    docker push "$ECR_URI`:latest"
    docker push "$ECR_URI`:$GIT_HASH"
    Write-Host "Image pushed to $ECR_URI`:latest" -ForegroundColor Green
}

# Terraform deployment
Write-Host "Updating infrastructure with Terraform..." -ForegroundColor Yellow

Set-Location terraform
terraform workspace select $Environment 2>$null
if ($LASTEXITCODE -ne 0) {
    terraform workspace new $Environment
}

# Update task definition with new environment variables
$terraformArgs = @("apply", "-target=aws_ecs_task_definition.app", "-auto-approve") + $TF_VARS
& terraform @terraformArgs

# Force ECS service update
Write-Host "Triggering ECS service update..." -ForegroundColor Yellow
$CLUSTER_NAME = "ulabs-subscription-app"
$SERVICE_NAME = "ulabs-subscription-app-$Environment-app"

aws ecs update-service --cluster $CLUSTER_NAME --service $SERVICE_NAME --force-new-deployment

Write-Host "Deployment initiated. Monitor progress with:" -ForegroundColor Green
Write-Host "aws ecs describe-services --cluster $CLUSTER_NAME --services $SERVICE_NAME --query 'services[0].deployments'" -ForegroundColor Cyan

Set-Location ..
Write-Host "Deployment to $Environment completed!" -ForegroundColor Green