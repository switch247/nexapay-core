# ---------------------------------------------------------------------------
# NexaPay Core — Terraform Kafka module (M16)
#
# Provisions an AWS MSK cluster (managed Kafka). To use a self-managed Kafka
# on EC2 instead, replace the aws_msk_cluster with EC2 instances running
# Kafka.
# ---------------------------------------------------------------------------

variable "subnet_ids" {
  description = "Private subnet IDs"
  type        = list(string)
}

variable "security_group_id" {
  description = "Database/security group ID"
  type        = string
}

variable "broker_node_type" {
  description = "MSK broker instance type"
  type        = string
  default     = "kafka.t3.small"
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

variable "kafka_version" {
  description = "Kafka version"
  type        = string
  default     = "3.9"
}

# ---------------------------------------------------------------------------
# MSK cluster
# ---------------------------------------------------------------------------

resource "aws_msk_cluster" "kafka" {
  cluster_name       = "${var.cluster_name}-kafka"
  kafka_version      = var.kafka_version
  number_of_broker_nodes = var.environment == "production" ? 3 : 1

  broker_node_group_info {
    instance_type = var.broker_node_type
    client_subnets = var.subnet_ids
    security_groups = [var.security_group_id]
    storage_info {
      ebs_storage_info {
        volume_size = 100
      }
    }
  }

  encryption_info {
    encryption_in_transit {
      client_broker = "TLS_PLAINTEXT"
    }
  }

  enhanced_monitoring = var.environment == "production" ? "PER_BROKER" : "DEFAULT"

  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-kafka"
    Role = "kafka"
  })
}

# ---------------------------------------------------------------------------
# Outputs
# ---------------------------------------------------------------------------

output "bootstrap_brokers" {
  value     = aws_msk_cluster.kafka.bootstrap_brokers_tls
  sensitive = false
}

output "bootstrap_brokers_plaintext" {
  value     = aws_msk_cluster.kafka.bootstrap_brokers
  sensitive = false
}

output "cluster_arn" {
  value = aws_msk_cluster.kafka.arn
}
