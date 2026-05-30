# ---------------------------------------------------------------------------
# NexaPay Core — Terraform MongoDB module (M16)
#
# Provisions a self-managed MongoDB node on EC2. To use AWS DocumentDB
# instead, replace the aws_instance with an aws_docdb_cluster resource and
# adjust the outputs accordingly.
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
  description = "EC2 instance type"
  type        = string
  default     = "t3.medium"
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

# ---------------------------------------------------------------------------
# MongoDB EC2 instance
# ---------------------------------------------------------------------------

resource "aws_instance" "mongodb" {
  count             = 1
  ami               = data.aws_ami.ubuntu.id
  instance_type     = var.instance_type
  subnet_id         = var.subnet_ids[0]
  security_groups   = [var.security_group_id]
  key_name          = var.key_name

  root_block_device {
    volume_size = 50
    volume_type = "gp3"
  }

  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-mongodb"
    Role = "mongodb"
  })

  user_data = <<-EOF
              #!/bin/bash
              set -e
              apt-get update
              apt-get install -y gnupg curl
              curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc | \
                gpg -o /usr/share/keyrings/mongodb-server-7.0.gpg --dearmor
              echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-7.0.gpg ] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse" | \
                tee /etc/apt/sources.list.d/mongodb-org-7.0.list
              apt-get update
              apt-get install -y mongodb-org
              systemctl enable mongod
              systemctl start mongod
              # Bind to all interfaces so the worker can connect
              sed -i 's/bindIp: 127.0.0.1/bindIp: 0.0.0.0/' /etc/mongod.conf
              systemctl restart mongod
              EOF
}

data "aws_ami" "ubuntu" {
  most_recent = true
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-amd64-server-*"]
  }
  owners = ["099720109477"] # Canonical
}

variable "key_name" {
  description = "EC2 key pair name for SSH access"
  type        = string
  default     = "nexapay"
}

# ---------------------------------------------------------------------------
# Outputs
# ---------------------------------------------------------------------------

output "endpoint" {
  value = aws_instance.mongodb[0].private_ip
}

output "uri" {
  value     = "mongodb://${aws_instance.mongodb[0].private_ip}:27017/nexapay"
  sensitive = true
}

output "instance_id" {
  value = aws_instance.mongodb[0].id
}
