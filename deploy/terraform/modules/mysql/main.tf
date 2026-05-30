# ---------------------------------------------------------------------------
# NexaPay Core — Terraform MySQL module (M16)
#
# Provisions an Amazon RDS MySQL instance. To use a self-managed MySQL on
# EC2 instead, replace the aws_db_instance with an aws_instance resource.
# ---------------------------------------------------------------------------

variable "subnet_ids" {
  description = "Private subnet IDs"
  type        = list(string)
}

variable "security_group_id" {
  description = "Database security group ID"
  type        = string
}

variable "instance_type" {
  description = "RDS instance class"
  type        = string
  default     = "db.t3.medium"
}

variable "allocated_storage" {
  description = "Storage in GB"
  type        = number
  default     = 100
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

variable "mysql_password" {
  description = "Master password for MySQL"
  type        = string
  sensitive   = true
}

variable "mysql_username" {
  description = "Master username for MySQL"
  type        = string
  default     = "nexapay"
}

variable "mysql_database" {
  description = "Initial database name"
  type        = string
  default     = "nexapay_ledger"
}

# ---------------------------------------------------------------------------
# RDS MySQL instance
# ---------------------------------------------------------------------------

resource "aws_db_instance" "mysql" {
  identifier             = "${var.cluster_name}-mysql"
  engine                 = "mysql"
  engine_version         = "8.0"
  instance_class         = var.instance_type
  allocated_storage      = var.allocated_storage
  storage_type           = "gp3"
  db_name                = var.mysql_database
  username               = var.mysql_username
  password               = var.mysql_password
  vpc_security_group_ids = [var.security_group_id]
  subnet_ids             = var.subnet_ids
  multi_az               = var.environment == "production"
  publicly_accessible    = false
  backup_retention_period = var.environment == "production" ? 7 : 0
  skip_final_snapshot    = var.environment != "production"
  deletion_protection    = var.environment == "production"

  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-mysql"
    Role = "mysql"
  })

  parameter_group {
    name = "default.mysql8.0"
  }
}

# ---------------------------------------------------------------------------
# Outputs
# ---------------------------------------------------------------------------

output "endpoint" {
  value = aws_db_instance.mysql.endpoint
}

output "uri" {
  value     = "mysql://${var.mysql_username}:${var.mysql_password}@${aws_db_instance.mysql.endpoint}:3306/${var.mysql_database}"
  sensitive = true
}

output "instance_id" {
  value = aws_db_instance.mysql.id
}

output "port" {
  value = 3306
}
