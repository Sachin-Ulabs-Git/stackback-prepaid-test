# iam-backend.tf - IAM permissions for Terraform backend (S3 + DynamoDB)

# IAM policy for Terraform backend access
resource "aws_iam_policy" "terraform_backend" {
  name        = "TerraformBackendAccess"
  description = "Policy for Terraform to access S3 backend and DynamoDB locks"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "S3BackendAccess"
        Effect = "Allow"
        Action = [
          "s3:CreateBucket",
          "s3:DeleteBucket",
          "s3:GetBucketVersioning",
          "s3:PutBucketVersioning",
          "s3:GetBucketEncryption",
          "s3:PutBucketEncryption",
          "s3:GetBucketPublicAccessBlock",
          "s3:PutBucketPublicAccessBlock",
          "s3:ListBucket",
          "s3:GetObject",
          "s3:PutObject",
          "s3:DeleteObject"
        ]
        Resource = [
          "arn:aws:s3:::ulabs-terraform-state-ap-south-1",
          "arn:aws:s3:::ulabs-terraform-state-ap-south-1/*"
        ]
      },
      {
        Sid    = "DynamoDBLockAccess"
        Effect = "Allow"
        Action = [
          "dynamodb:CreateTable",
          "dynamodb:DeleteTable",
          "dynamodb:DescribeTable",
          "dynamodb:GetItem",
          "dynamodb:PutItem",
          "dynamodb:DeleteItem",
          "dynamodb:TagResource"
        ]
        Resource = "arn:aws:dynamodb:ap-south-1:415529767369:table/terraform-locks"
      }
    ]
  })

  tags = {
    Name        = "TerraformBackendAccess"
    Environment = "infrastructure"
    ManagedBy   = "terraform"
  }
}

# Attach policy to existing deployment user (if it exists)
# Note: This assumes the user exists. If not, this resource will fail gracefully.
resource "aws_iam_user_policy_attachment" "deployment_user_backend_access" {
  user       = "ulabs-deployment"
  policy_arn = aws_iam_policy.terraform_backend.arn
}