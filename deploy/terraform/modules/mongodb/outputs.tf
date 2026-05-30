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
