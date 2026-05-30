# ---------------------------------------------------------------------------
# NexaPay Core — Terraform root module (M16)
#
# Provisions the managed infrastructure for the NexaPay platform:
#   - VPC + networking
#   - Managed MongoDB, MySQL, Redis, Kafka
#   - Secrets Manager secrets
#
# Usage:
#   terraform init
#   cp terraform.tfvars.example terraform.tfvars
#   # edit terraform.tfvars with real values
#   terraform plan
#   terraform apply
# ---------------------------------------------------------------------------

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.5"
    }
  }

  backend "s3" {
    bucket = "nexapay-terraform-state"
    key    = "nexapay-core/terraform.tfstate"
    region = var.aws_region
  }
}

provider "aws" {
  region = var.aws_region
}

provider "tls" {}

provider "random" {}

# ---------------------------------------------------------------------------
# Networking
# ---------------------------------------------------------------------------

module "network" {
  source = "./modules/network"

  cluster_name    = var.cluster_name
  environment     = var.environment
  vpc_cidr        = var.vpc_cidr
  private_subnet_cidrs = var.private_subnet_cidrs
  public_subnet_cidrs  = var.public_subnet_cidrs
  az_count        = var.az_count
  common_tags     = var.common_tags
}

# ---------------------------------------------------------------------------
# Infrastructure services
# ---------------------------------------------------------------------------

module "mongodb" {
  source = "./modules/mongodb"

  subnet_ids      = module.network.private_subnet_ids
  security_group_id = module.network.security_group_ids.db
  instance_type   = var.mongodb_instance_type
  common_tags     = var.common_tags
  cluster_name    = var.cluster_name
  environment     = var.environment
  key_name        = var.key_name
}

module "mysql" {
  source = "./modules/mysql"

  subnet_ids         = module.network.private_subnet_ids
  security_group_id  = module.network.security_group_ids.db
  instance_type      = var.mysql_instance_type
  allocated_storage   = var.allocated_storage
  common_tags        = var.common_tags
  cluster_name       = var.cluster_name
  environment        = var.environment
  mysql_password     = var.mysql_password
  mysql_username     = var.mysql_username
  mysql_database     = var.mysql_database
}

module "redis" {
  source = "./modules/redis"

  subnet_ids       = module.network.private_subnet_ids
  security_group_id = module.network.security_group_ids.db
  node_type        = var.redis_instance_type
  common_tags      = var.common_tags
  cluster_name     = var.cluster_name
  environment      = var.environment
  auth_token       = var.redis_auth_token
}

module "kafka" {
  source = "./modules/kafka"

  subnet_ids      = module.network.private_subnet_ids
  security_group_id = module.network.security_group_ids.kafka
  broker_node_type = var.kafka_instance_type
  common_tags      = var.common_tags
  cluster_name     = var.cluster_name
  environment      = var.environment
  kafka_version    = var.kafka_version
}

module "secrets" {
  source = "./modules/secrets"

  common_tags         = var.common_tags
  cluster_name        = var.cluster_name
  jwt_access_secret   = var.jwt_access_secret
  api_key_hmac_secret = var.api_key_hmac_secret
  totp_encryption_key = var.totp_encryption_key
  pii_encryption_key  = var.pii_encryption_key
  pii_index_secret    = var.pii_index_secret
  webhook_signing_secret = var.webhook_signing_secret
  mysql_password      = var.mysql_password
  redis_auth_token    = var.redis_auth_token
}
