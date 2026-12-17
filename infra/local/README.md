# LocalStack lab infrastructure (template)

Terraform templates for the `adapters/aws-local` lab seam. **Templates only** — nothing here
provisions a real AWS account, and no credential value is stored in the repository.

## Usage (operator-owned host)

```bash
cd infra/local
export AWS_ACCESS_KEY_ID=...      # operator-provided; LocalStack placeholder is fine
export AWS_SECRET_ACCESS_KEY=...  # operator-provided; LocalStack placeholder is fine
terraform init
terraform plan -var='localstack_endpoint=http://127.0.0.1:4566' -var='unit_id=demo'
terraform apply -var='localstack_endpoint=http://127.0.0.1:4566' -var='unit_id=demo'
```

`aws_access_key_id` / `aws_secret_access_key` are declared `sensitive` with no defaults; pass them
via the operator's environment (TF_VAR_*) or CLI, never via a committed `terraform.tfvars`.

## What this proves

The deploy contract is target-agnostic: the same four hooks run against Railway (primary real
target) and against a LocalStack lab (portability seam). It does **not** claim a production AWS
deploy path, a multi-replica writer, or hosted secret injection.
