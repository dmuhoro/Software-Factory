output "lab_bucket" {
  description = "Artifact bucket created in LocalStack for the unit."
  value       = aws_s3_bucket.lab_artifacts.bucket
}

output "healthcheck_path" {
  description = "Path appended to localstack_endpoint by adapters/aws-local/healthcheck.sh."
  value       = "/_localstack/health"
}
