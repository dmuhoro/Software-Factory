variable "localstack_endpoint" {
  description = "LocalStack endpoint URL for the lab adapter (operator-provided, not a secret)."
  type        = string
}

variable "unit_id" {
  description = "Unit identifier; must match SF_UNIT_ID passed to the deploy adapter."
  type        = string
}

variable "region" {
  description = "AWS region emulated by LocalStack."
  type        = string
  default     = "us-east-1"
}

# Names only. No default, no value in this template; supplied by the operator at apply time.
variable "aws_access_key_id" {
  description = "Operator-provided lab access key id (LocalStack placeholder is fine)."
  type        = string
  sensitive   = true
}

variable "aws_secret_access_key" {
  description = "Operator-provided lab secret access key (LocalStack placeholder is fine)."
  type        = string
  sensitive   = true
}
