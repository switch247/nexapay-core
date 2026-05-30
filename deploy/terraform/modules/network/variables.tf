variable "cluster_name" {
  description = "Name prefix for resources"
  type        = string
}

variable "environment" {
  description = "Environment tag"
  type        = string
  default     = "dev"
}

variable "vpc_cidr" {
  description = "VPC CIDR block"
  type        = string
  default     = "10.0.0.0/16"
}

variable "private_subnet_cidrs" {
  description = "Private subnet CIDRs"
  type        = list(string)
}

variable "public_subnet_cidrs" {
  description = "Public subnet CIDRs"
  type        = list(string)
}

variable "az_count" {
  description = "Number of AZs"
  type        = number
  default     = 3
}

variable "common_tags" {
  description = "Common tags"
  type        = map(string)
  default     = {}
}
