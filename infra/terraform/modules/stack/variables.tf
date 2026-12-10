variable "project" {
  type    = string
  default = "waylo"
}

variable "environment" {
  type        = string
  description = "staging or production"
}

variable "region" {
  type    = string
  default = "ap-south-1"
}

# ── DNS / HTTPS ──
variable "domain_name" {
  type        = string
  description = "Apex domain you own, e.g. waylo.app. A Route 53 public hosted zone for it must already exist."
}

variable "hosted_zone_id" {
  type        = string
  description = "ID of the Route 53 public hosted zone for domain_name."
}

variable "api_subdomain" {
  type        = string
  description = "api -> api.<domain>; staging typically uses api-staging."
  default     = "api"
}

variable "cdn_subdomain" {
  type    = string
  default = "cdn"
}

variable "cors_origins" {
  type        = list(string)
  description = "Browser origins allowed to call the API and PUT to the media bucket (the admin dashboard)."
  default     = []
}

# ── Network ──
variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "enable_nat_gateway" {
  type        = bool
  description = <<-EOT
    false (default): API tasks run in PUBLIC subnets with public IPs, reachable only from the load balancer
    (security group). No NAT gateway is created, saving roughly one NAT's hourly + per-GB charge.
    true: API tasks run in PRIVATE subnets and reach the internet (Google Maps, FCM, APNs, SMTP) through
    ONE NAT gateway. Tighter network posture, higher fixed monthly cost.
  EOT
  default     = false
}

# ── API (ECS Fargate) ──
variable "image_tag" {
  type        = string
  description = "Tag of the API image in ECR to run. The deploy workflow overrides this by registering new task definition revisions."
  default     = "bootstrap"
}

variable "api_cpu" {
  type    = number
  default = 512
}

variable "api_memory" {
  type    = number
  default = 1024
}

variable "api_desired_count" {
  type    = number
  default = 1
}

variable "api_max_count" {
  type    = number
  default = 4
}

variable "extra_environment" {
  type        = map(string)
  description = "Additional NON-secret environment variables for the API container (e.g. MAIL_PROVIDER, SMTP_HOST, MAIL_FROM, APNS_BUNDLE_ID)."
  default     = {}
}

# ── Database (RDS PostgreSQL + PostGIS) ──
variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 20
}

variable "db_max_allocated_storage_gb" {
  type    = number
  default = 100
}

variable "db_multi_az" {
  type    = bool
  default = false
}

variable "db_backup_retention_days" {
  type    = number
  default = 7
}

variable "db_deletion_protection" {
  type    = bool
  default = true
}

variable "db_engine_version" {
  type        = string
  description = "PostgreSQL major version. PostGIS is enabled by the first Prisma migration (CREATE EXTENSION postgis)."
  default     = "17"
}

# ── Redis-compatible cache (ElastiCache for Valkey) ──
variable "cache_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "cache_replicas" {
  type        = number
  description = "0 = single node (staging). 1+ = replica(s) with automatic failover (production)."
  default     = 0
}

# ── Monitoring / cost ──
variable "alarm_email" {
  type        = string
  description = "Email address subscribed to the alarm SNS topic and the budget alert."
}

variable "monthly_budget_usd" {
  type    = number
  default = 100
}

variable "log_retention_days" {
  type    = number
  default = 30
}

# ── CI/CD ──
variable "github_repository" {
  type        = string
  description = "owner/repo allowed to assume the deploy role through GitHub OIDC. Empty = do not create the role."
  default     = ""
}

variable "create_github_oidc_provider" {
  type        = bool
  description = "Create the account-wide GitHub OIDC provider. Set true in exactly ONE environment per AWS account."
  default     = false
}
