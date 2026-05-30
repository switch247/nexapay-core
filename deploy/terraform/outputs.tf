# ---------------------------------------------------------------------------
# NexaPay Core — Terraform outputs (M16)
# ---------------------------------------------------------------------------

output "vpc_id" {
  description = "ID of the provisioned VPC"
  value       = module.network.vpc_id
}

output "private_subnet_ids" {
  description = "IDs of the private subnets"
  value       = module.network.private_subnet_ids
}

output "security_group_ids" {
  description = "Security group IDs for the application services"
  value       = module.network.security_group_ids
}

output "mongodb_endpoint" {
  description = "Connection endpoint for MongoDB"
  value       = module.mongodb.endpoint
}

output "mongodb_uri" {
  description = "MongoDB connection URI"
  value       = module.mongodb.uri
  sensitive   = true
}

output "mysql_endpoint" {
  description = "Endpoint for the MySQL instance"
  value       = module.mysql.endpoint
}

output "mysql_uri" {
  description = "MySQL connection URI"
  value       = module.mysql.uri
  sensitive   = true
}

output "redis_endpoint" {
  description = "Endpoint for the Redis instance"
  value       = module.redis.endpoint
}

output "redis_uri" {
  description = "Redis connection URI"
  value       = module.redis.uri
  sensitive   = true
}

output "kafka_bootstrap_brokers" {
  description = "Kafka bootstrap broker endpoints"
  value       = module.kafka.bootstrap_brokers
}

output "secrets_manager_secrets" {
  description = "ARNs of the secrets stored in Secrets Manager"
  value       = module.secrets.secret_arns
}

output "alb_dns_name" {
  description = "DNS name of the application load balancer (if created)"
  value       = module.network.alb_dns_name
}
