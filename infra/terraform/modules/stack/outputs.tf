output "api_url" {
  value = "https://${local.api_fqdn}"
}

output "cdn_url" {
  value = "https://${local.cdn_fqdn}"
}

output "ecr_repository_url" {
  value = aws_ecr_repository.api.repository_url
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}

output "ecs_service" {
  value = aws_ecs_service.api.name
}

output "task_definition_family" {
  value = aws_ecs_task_definition.api.family
}

output "task_subnets" {
  description = "Subnets for one-off tasks (migrations)."
  value       = var.enable_nat_gateway ? aws_subnet.private[*].id : aws_subnet.public[*].id
}

output "task_security_group" {
  value = aws_security_group.api.id
}

output "task_assign_public_ip" {
  value = var.enable_nat_gateway ? "DISABLED" : "ENABLED"
}

output "media_bucket" {
  value = aws_s3_bucket.media.bucket
}

output "log_group" {
  value = aws_cloudwatch_log_group.api.name
}

output "deploy_role_arn" {
  description = "Set as the AWS_DEPLOY_ROLE_ARN variable of the matching GitHub environment."
  value       = local.create_deploy ? aws_iam_role.deploy[0].arn : null
}

output "owner_secret_names" {
  description = "Secrets Manager entries the owner must fill in (a single space = not configured)."
  value       = [for s in aws_secretsmanager_secret.owner : s.name]
}

output "db_endpoint" {
  value = aws_db_instance.main.address
}
