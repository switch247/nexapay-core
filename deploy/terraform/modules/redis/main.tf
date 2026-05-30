# ---------------------------------------------------------------------------
# NexaPay Core — Terraform Redis module (M16)
#
# Provisions an Amazon ElastiCache Redis cluster. To use a self-managed Redis
# on EC2 instead, replace the aws_elasticache_replication_group with an
# aws_instance resource.
# ---------------------------------------------------------------------------

variable "subnet_ids" {
  description = "Private subnet IDs"
  type        = list(string)
}

variable "security_group_id" {
  description = "Database security group ID"
  type        = string
}

variable "node_type" {
  description = "ElastiCache node type"
  type        = string
  default     = "cache.t3.micro"
}

variable "common_tags" {
  description = "Common tags"
  type        = map(string)
  default     = {}
}

variable "cluster_name" {
  description = "Name prefix"
  type        = string
}

variable "environment" {
  description = "Environment tag"
  type        = string
  default     = "dev"
}

variable "auth_token" {
  description = "Redis AUTH token"
  type        = string
  sensitive   = true
  default     = ""
}

# ---------------------------------------------------------------------------
# ElastiCache subnet group and replication group
# ---------------------------------------------------------------------------

resource "aws_elasticache_subnet_group" "redis" {
  name       = "${var.cluster_name}-redis-subnet-group"
  subnet_ids = var.subnet_ids
  tags       = var.common_tags
}

resource "aws_elasticache_replication_group" "redis" {
  replication_group_id          = "${var.cluster_name}-redis"
  description                   = "NexaPay Redis cache"
  node_type                     = var.node_type
  number_cache_nodes            = var.environment == "production" ? 2 : 1
  automatic_failover_enabled    = var.environment == "production"
  multi_az_enabled              = var.environment == "production"
  subnet_group_name             = aws_elasticache_subnet_group.redis.name
  security_group_ids            = [var.security_group_id]
  at_rest_encryption_enabled    = true
  transit_encryption_enabled    = false
  snapshot_retention_limit      = var.environment == "production" ? 7 : 0
  automatic_failover_enabled    = var.environment == "production"

  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-redis"
    Role = "redis"
  })
}

# ---------------------------------------------------------------------------
# Outputs
# ---------------------------------------------------------------------------

output "endpoint" {
  value = aws_elasticache_replication_group.redis.primary_endpoint_address
}

output "uri" {
  value     = "redis://${var.auth_token}@${aws_elasticache_replication_group.redis.primary_endpoint_address}:6379/1"
  sensitive = true
}

output "port" {
  value = aws_elasticache_replication_group.redis.primary_endpoint_port
}
