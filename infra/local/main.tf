terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region                      = var.region
  endpoints {
    s3 = var.localstack_endpoint
  }
  # Lab-only: credentials are read from the operator's environment/CLI config at apply time.
  # This template never stores, prints, or commits a credential value.
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  access_key                  = var.aws_access_key_id
  secret_key                  = var.aws_secret_access_key
}

resource "aws_s3_bucket" "lab_artifacts" {
  bucket = "sf-lab-${var.unit_id}"
}
