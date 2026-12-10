# ───────────── Secrets Manager ─────────────
# One secret per sensitive environment variable of the API (apps/api/src/config/env.ts).
#
# - DATABASE_URL, REDIS_URL and JWT_ACCESS_SECRET are generated here.
# - The "owner supplied" secrets are created holding a single space, which the
#   API treats as "not configured" (the feature stays on its no-credential
#   fallback). The owner pastes the real value in the AWS console or with
#   `aws secretsmanager put-secret-value`; Terraform never overwrites it
#   (ignore_changes) and the value never enters this repository.
#
# NOTE: generated values are stored in Terraform state. The state bucket is
# private and encrypted; treat access to it like access to production.
# BILLING: per-secret monthly charge + API calls.

resource "random_password" "jwt" {
  length  = 64
  special = false
}

locals {
  generated_secrets = {
    DATABASE_URL      = "postgresql://${aws_db_instance.main.username}:${random_password.db.result}@${aws_db_instance.main.address}:${aws_db_instance.main.port}/${aws_db_instance.main.db_name}?sslmode=require"
    JWT_ACCESS_SECRET = random_password.jwt.result
  }

  # Values the owner obtains from third parties. Keep in sync with env.ts.
  owner_secret_names = [
    "SMTP_USER",
    "SMTP_PASS",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "GOOGLE_MAPS_SERVER_KEY",
    "FCM_SERVICE_ACCOUNT_BASE64",
    "APNS_KEY_ID",
    "APNS_TEAM_ID",
    "APNS_KEY_BASE64",
    "EXPO_ACCESS_TOKEN",
    "OBSERVE_APP_KEY",
    "OBSERVE_APP_SECRET",
  ]
}

resource "aws_secretsmanager_secret" "generated" {
  for_each                = toset(keys(local.generated_secrets))
  name                    = "${local.name}/${each.key}"
  recovery_window_in_days = var.environment == "production" ? 30 : 7
  tags                    = local.tags
}

resource "aws_secretsmanager_secret_version" "generated" {
  for_each      = aws_secretsmanager_secret.generated
  secret_id     = each.value.id
  secret_string = local.generated_secrets[each.key]
}

resource "aws_secretsmanager_secret" "owner" {
  for_each                = toset(local.owner_secret_names)
  name                    = "${local.name}/${each.key}"
  description             = "Set by the owner. A single space means: not configured."
  recovery_window_in_days = var.environment == "production" ? 30 : 7
  tags                    = local.tags
}

resource "aws_secretsmanager_secret_version" "owner" {
  for_each      = aws_secretsmanager_secret.owner
  secret_id     = each.value.id
  secret_string = " "

  lifecycle {
    ignore_changes = [secret_string]
  }
}

locals {
  all_secret_arns = merge(
    { for k, s in aws_secretsmanager_secret.generated : k => s.arn },
    { for k, s in aws_secretsmanager_secret.owner : k => s.arn },
  )
}
