terraform {
  required_version = ">= 1.5.0"
}

# Starter for a new lab target. Copy this directory to infra/local/<target>/, declare a provider
# and resources here, and mirror the variable naming used by adapters/<target>/.
# No credentials, endpoints, or account identifiers are stored in this template.
resource "terraform_data" "placeholder" {
  input = var.unit_id
}
