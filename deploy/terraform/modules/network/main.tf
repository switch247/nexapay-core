# ---------------------------------------------------------------------------
# NexaPay Core — Terraform network module (M16)
#
# Provisions a VPC with public/private subnets across AZs, an internet
# gateway, NAT gateways, route tables, and security groups.
# ---------------------------------------------------------------------------

resource "aws_vpc" "this" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-vpc"
  })
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-igw"
  })
}

# Public subnets (one per AZ)
resource "aws_subnet" "public" {
  count             = var.az_count
  vpc_id            = aws_vpc.this.id
  cidr_block        = var.public_subnet_cidrs[count.index]
  availability_zone = data.aws_availability_zones.available.names[count.index]
  map_public_ip_on_launch = true
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-public-${count.index}"
    Type = "public"
  })
}

# Private subnets (one per AZ)
resource "aws_subnet" "private" {
  count             = var.az_count
  vpc_id            = aws_vpc.this.id
  cidr_block        = var.private_subnet_cidrs[count.index]
  availability_zone = data.aws_availability_zones.available.names[count.index]
  map_public_ip_on_launch = false
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-private-${count.index}"
    Type = "private"
  })
}

data "aws_availability_zones" "available" {
  state = "available"
}

# NAT gateways (one per AZ, in public subnets)
resource "aws_eip" "nat" {
  count = var.az_count
  domain = "vpc"
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-nat-eip-${count.index}"
  })
}

resource "aws_nat_gateway" "this" {
  count     = var.az_count
  allocation_id = aws_eip.nat[count.index].id
  subnet_id     = aws_subnet.public[count.index].id
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-nat-${count.index}"
  })
}

# Public route table
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-public-rt"
  })
}

resource "aws_route_table_association" "public" {
  count = var.az_count
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# Private route tables (one per AZ via its NAT gateway)
resource "aws_route_table" "private" {
  count = var.az_count
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.this[count.index].id
  }
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-private-rt-${count.index}"
  })
}

resource "aws_route_table_association" "private" {
  count = var.az_count
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private[count.index].id
}

# ---------------------------------------------------------------------------
# Security groups
# ---------------------------------------------------------------------------

resource "aws_security_group" "alb" {
  name        = "${var.cluster_name}-alb-sg"
  description = "Allow HTTP(S) to the application load balancer"
  vpc_id      = aws_vpc.this.id

  ingress {
    description = "HTTP from the internet"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    description = "HTTPS from the internet"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    description = "Allow all outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-alb-sg"
  })
}

resource "aws_security_group" "app" {
  name        = "${var.cluster_name}-app-sg"
  description = "Allow traffic from ALB to application services"
  vpc_id      = aws_vpc.this.id

  ingress {
    description = "HTTP from ALB"
    from_port   = 3000
    to_port     = 3002
    protocol    = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  ingress {
    description = "gRPC from API gateway to ledger"
    from_port   = 50051
    to_port     = 50051
    protocol    = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    description = "Allow all outbound to infrastructure"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-app-sg"
  })
}

resource "aws_security_group" "db" {
  name        = "${var.cluster_name}-db-sg"
  description = "Allow database traffic from application services only"
  vpc_id      = aws_vpc.this.id

  ingress {
    description = "MySQL from app"
    from_port   = 3306
    to_port     = 3306
    protocol    = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  ingress {
    description = "MongoDB from app"
    from_port   = 27017
    to_port     = 27017
    protocol    = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  ingress {
    description = "Redis from app"
    from_port   = 6379
    to_port     = 6379
    protocol    = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  egress {
    description = "Allow all outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-db-sg"
  })
}

resource "aws_security_group" "kafka" {
  name        = "${var.cluster_name}-kafka-sg"
  description = "Allow Kafka traffic from application services only"
  vpc_id      = aws_vpc.this.id

  ingress {
    description = "Kafka broker from app"
    from_port   = 9092
    to_port     = 9092
    protocol    = "tcp"
    security_groups = [aws_security_group.app.id]
  }
  egress {
    description = "Allow all outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-kafka-sg"
  })
}

# ---------------------------------------------------------------------------
# Application Load Balancer (optional entry point)
# ---------------------------------------------------------------------------

resource "aws_lb" "this" {
  name               = "${var.cluster_name}-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id
  enable_deletion_protection = var.environment == "production"

  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-alb"
  })
}

resource "aws_lb_target_group" "api_gateway" {
  name     = "${var.cluster_name}-api-gateway-tg"
  port     = 3000
  protocol = "HTTP"
  vpc_id   = aws_vpc.this.id

  health_check {
    enabled         = true
    path            = "/health"
    protocol        = "HTTP"
    interval        = 10
    timeout         = 3
    healthy_threshold = 2
    unhealthy_threshold = 3
    matcher         = "200"
  }

  tags = merge(var.common_tags, {
    Name = "${var.cluster_name}-api-gateway-tg"
  })
}

resource "aws_lb_listener" "api_gateway" {
  load_balancer_arn = aws_lb.this.id
  port              = "80"
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api_gateway.arn
  }
}
