variable "region" {
  type    = string
  default = "ap-south-1" # Mumbai: closest region to the first market (India)
}

variable "domain_name" {
  type = string
}

variable "hosted_zone_id" {
  type = string
}

variable "api_subdomain" {
  type    = string
  default = "api-staging"
}

variable "cdn_subdomain" {
  type    = string
  default = "cdn-staging"
}

variable "cors_origins" {
  type    = list(string)
  default = []
}

variable "alarm_email" {
  type = string
}

variable "image_tag" {
  type    = string
  default = "bootstrap"
}

variable "extra_environment" {
  type    = map(string)
  default = {}
}

variable "github_repository" {
  type    = string
  default = ""
}

variable "create_github_oidc_provider" {
  type    = bool
  default = false
}

variable "enable_nat_gateway" {
  type    = bool
  default = false
}

variable "api_cpu" {
  type    = number
  default = 256
}

variable "api_memory" {
  type    = number
  default = 512
}

variable "api_desired_count" {
  type    = number
  default = 1
}

variable "api_max_count" {
  type    = number
  default = 2
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "db_multi_az" {
  type    = bool
  default = false
}

variable "db_backup_retention_days" {
  type    = number
  default = 3
}

variable "db_deletion_protection" {
  type    = bool
  default = true
}

variable "cache_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "cache_replicas" {
  type    = number
  default = 0
}

variable "monthly_budget_usd" {
  type    = number
  default = 90
}

variable "log_retention_days" {
  type    = number
  default = 14
}
