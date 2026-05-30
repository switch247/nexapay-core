# ---------------------------------------------------------------------------
# NexaPay Core — Terraform variables (M16)
# ---------------------------------------------------------------------------

variable "aws_region" {
  description = "AWS region for all resources"
  type        = string
  default     = "us-east-1"
}

variable "cluster_name" {
  description = "Name prefix for all provisioned resources"
  type        = string
  default     = "nexapay"
}

variable "environment" {
  description = "Environment tag (dev, staging, production)"
  type        = string
  default     = "dev"
  validation {
    condition     = contains(["dev", "staging", "production"], var.environment)
    error_message = "environment must be dev, staging, or production."
  }
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

variable "private_subnet_cidrs" {
  description = "CIDR blocks for private subnets (one per AZ)"
  type        = list(string)
  default     = ["10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"]
}

variable "public_subnet_cidrs" {
  description = "CIDR blocks for public subnets (one per AZ)"
  type        = list(string)
  default     = ["10.0.101.0/24", "10.0.102.0/24", "10.0.103.0/24"]
}

variable "az_count" {
  description = "Number of availability zones to use"
  type        = number
  default     = 3
  validation {
    condition     = var.az_count > 0 && var.az_count <= 3
    error_message = "az_count must be between 1 and 3."
  }
}

variable "instance_type" {
  description = "EC2 instance type for self-managed service nodes"
  type        = string
  default     = "t3.medium"
}

variable "mongodb_instance_type" {
  description = "Instance type for MongoDB/DocumentDB nodes"
  type        = string
  default     = "t3.medium"
}

variable "mysql_instance_type" {
  description = "Instance type for MySQL/RDS nodes"
  type        = string
  default     = "t3.medium"
}

variable "redis_instance_type" {
  description = "Instance type for Redis/ElastiCache nodes"
  type        = string
  default     = "cache.t3.micro"
}

variable "kafka_instance_type" {
  description = "Instance type for Kafka/MSK broker nodes"
  type        = string
  default     = "kafka.t3.small"
}

variable "enable_managed_services" {
  description = "When true, use AWS managed services (DocumentDB, RDS, ElastiCache, MSK). When false, fall back to self-managed equivalents."
  type        = bool
  default     = true
}

variable "mysql_password" {
  description = "MySQL root password (managed externally via Secrets Manager in production)"
  type        = string
  sensitive   = true
}

variable "redis_auth_token" {
  description = "Redis AUTH token (managed externally via Secrets Manager in production)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "enable_kafka_ui" {
  description = "Deploy the Kafka UI for development inspection"
  type        = bool
  default     = var.environment != "production"
}

variable "common_tags" {
  description = "Tags applied to all resources"
  type        = map(string)
  default = {
    Project = "nexapay-core"
    ManagedBy = "terraform"
    Environment = var.environment
  }
}

variable "key_name" {
  description = "EC2 key pair name for SSH access"
  type        = string
  default     = "nexapay"
}

variable "allocated_storage" {
  description = "RDS storage size in GB"
  type        = number
  default     = 100
}

variable "kafka_version" {
  description = "MSK Kafka version"
  type        = string
  default     = "3.9"
}

variable "jwt_access_secret" {
  description = "JWT access token secret"
  type        = string
  sensitive   = true
}

variable "api_key_hmac_secret" {
  description = "API key HMAC secret"
  type        = string
  sensitive   = true
}

variable "totp_encryption_key" {
  description = "TOTP encryption key (64 hex)"
  type        = string
  sensitive   = true
}

variable "pii_encryption_key" {
  description = "PII encryption key (64 hex)"
  type        = string
  sensitive   = true
}

variable "pii_index_secret" {
  description = "PII index secret"
  type        = string
  sensitive   = true
}

variable "webhook_signing_secret" {
  description = "Webhook signing secret"
  type        = string
  sensitive   = true
}

