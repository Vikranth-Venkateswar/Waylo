# Waylo production environment.
#
#   cd infra/terraform/envs/production
#   cp terraform.tfvars.example terraform.tfvars   # fill in; never commit terraform.tfvars
#   terraform init -backend-config="bucket=<state bucket from bootstrap>"
#   terraform plan      # review: every resource in the plan costs money once applied
#   terraform apply     # ONLY after the owner approves the spend (see COST_ESTIMATE.md)

terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  backend "s3" {
    key            = "waylo/production/terraform.tfstate"
    region         = "ap-south-1"
    dynamodb_table = "waylo-terraform-locks"
    encrypt        = true
    # bucket is passed at init time: -backend-config="bucket=..."
  }
}

provider "aws" {
  region = var.region
}

# CloudFront certificates must be issued in us-east-1.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
}

module "stack" {
  source = "../../modules/stack"

  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }

  environment    = "production"
  region         = var.region
  domain_name    = var.domain_name
  hosted_zone_id = var.hosted_zone_id
  api_subdomain  = var.api_subdomain
  cdn_subdomain  = var.cdn_subdomain
  cors_origins   = var.cors_origins
  alarm_email    = var.alarm_email

  image_tag         = var.image_tag
  extra_environment = var.extra_environment

  github_repository           = var.github_repository
  create_github_oidc_provider = var.create_github_oidc_provider

  enable_nat_gateway       = var.enable_nat_gateway
  api_cpu                  = var.api_cpu
  api_memory               = var.api_memory
  api_desired_count        = var.api_desired_count
  api_max_count            = var.api_max_count
  db_instance_class        = var.db_instance_class
  db_multi_az              = var.db_multi_az
  db_backup_retention_days = var.db_backup_retention_days
  db_deletion_protection   = var.db_deletion_protection
  cache_node_type          = var.cache_node_type
  cache_replicas           = var.cache_replicas
  monthly_budget_usd       = var.monthly_budget_usd
  log_retention_days       = var.log_retention_days
}

output "stack" {
  value = module.stack
}
