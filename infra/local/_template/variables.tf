variable "unit_id" {
  description = "Unit identifier; must match SF_UNIT_ID passed to the deploy adapter."
  type        = string
}

# Declare target credentials as sensitive, with no defaults, in the copied template.
