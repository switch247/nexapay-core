output "vpc_id" {
  value = aws_vpc.this.id
}

output "private_subnet_ids" {
  value = aws_subnet.private[*].id
}

output "public_subnet_ids" {
  value = aws_subnet.public[*].id
}

output "security_group_ids" {
  value = {
    alb   = aws_security_group.alb.id
    app   = aws_security_group.app.id
    db    = aws_security_group.db.id
    kafka = aws_security_group.kafka.id
  }
}

output "alb_dns_name" {
  value = aws_lb.this.dns_name
}

output "alb_id" {
  value = aws_lb.this.id
}
