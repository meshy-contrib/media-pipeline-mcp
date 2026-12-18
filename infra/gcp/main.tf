terraform {
  required_version = ">= 1.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }
}

variable "project_id" {
  description = "GCP project ID"
  type        = string
}

variable "region" {
  description = "GCP region"
  type        = string
  default     = "us-central1"
}

variable "environment" {
  description = "Environment name (dev, staging, prod)"
  type        = string
  default     = "prod"
}

variable "app_name" {
  description = "Application name"
  type        = string
  default     = "media-pipeline-mcp"
}

variable "docker_image" {
  description = "Docker image URI for the application"
  type        = string
}

variable "app_api_keys" {
  description = "Comma-separated operator-generated API keys for MCP application authentication"
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition     = alltrue([for key in split(",", var.app_api_keys) : length(trimspace(key)) > 0])
    error_message = "app_api_keys must contain one or more non-empty, comma-separated API keys."
  }
}

variable "mcp_allowed_hosts" {
  description = "Explicit Host header values accepted by the MCP server, including ports when applicable"
  type        = list(string)
  nullable    = false

  validation {
    condition = length(var.mcp_allowed_hosts) > 0 && alltrue([
      for host in var.mcp_allowed_hosts :
      length(host) > 0 && length(regexall("[[:space:],*]", host)) == 0
    ])
    error_message = "mcp_allowed_hosts must contain explicit, non-empty hosts without wildcards or commas."
  }
}

variable "artifact_retention_days" {
  description = "Number of days before artifacts are deleted"
  type        = number
  default     = 7
}

variable "cpu" {
  description = "CPU allocation (1 = 1 vCPU)"
  type        = number
  default     = 1
}

variable "memory" {
  description = "Memory in MiB"
  type        = number
  default     = 1024
}

variable "max_instances" {
  description = "Maximum number of instances"
  type        = number
  default     = 10
}

locals {
  name_prefix = "${var.app_name}-${var.environment}"
}

# Cloud Run Service
resource "google_cloud_run_service" "main" {
  name     = local.name_prefix
  location = var.region

  template {
    spec {
      container_concurrency = 80
      timeout_seconds       = 300

      containers {
        image = var.docker_image
        ports {
          name           = "http"
          container_port = 8080
        }
        env {
          name  = "NODE_ENV"
          value = var.environment
        }
        env {
          name  = "HOST"
          value = "0.0.0.0"
        }
        env {
          name  = "AUTH_ENABLED"
          value = "true"
        }
        env {
          name  = "MCP_ALLOWED_HOSTS"
          value = join(",", var.mcp_allowed_hosts)
        }
        env {
          name = "API_KEYS"
          value_from {
            secret_key_ref {
              name = google_secret_manager_secret.app_api_keys.secret_id
              key  = "latest"
            }
          }
        }
        env {
          name  = "STORAGE_TYPE"
          value = "gcs"
        }
        env {
          name  = "GCS_BUCKET"
          value = google_storage_bucket.artifacts.name
        }
        env {
          name  = "LOG_LEVEL"
          value = var.environment == "prod" ? "info" : "debug"
        }
        env {
          name  = "OTEL_EXPORTER_OTLP_ENDPOINT"
          value = "grpc://cloudtrace.googleapis.com:443"
        }
        resources {
          limits = {
            cpu    = "${var.cpu}"
            memory = "${var.memory}Mi"
          }
        }
      }
    }

    metadata {
      annotations = {
        "autoscaling.knative.dev/maxInstances"  = var.max_instances
        "run.googleapis.com/cloudsql-instances" = ""
      }
    }
  }

  traffic {
    percent         = 100
    latest_revision = true
  }

  depends_on = [
    google_storage_bucket_iam_member.service-account-storage,
    google_secret_manager_secret_version.app_api_keys,
    google_secret_manager_secret_iam_member.app_api_keys_access,
  ]
}

resource "google_cloud_run_service_iam_member" "public" {
  service  = google_cloud_run_service.main.name
  location = google_cloud_run_service.main.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Cloud Storage Bucket for artifacts
resource "google_storage_bucket" "artifacts" {
  name          = "${local.name_prefix}-artifacts-${var.project_id}"
  location      = var.region
  force_destroy = false

  uniform_bucket_level_access = true

  lifecycle_rule {
    condition {
      age = var.artifact_retention_days
    }
    action {
      type = "Delete"
    }
  }

  versioning {
    enabled = false
  }

  encryption {
    default_kms_key_name = ""
  }
}

resource "google_storage_bucket_iam_member" "service-account-storage" {
  bucket = google_storage_bucket.artifacts.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.cloudrun-sa.email}"
}

# Service Account for Cloud Run
resource "google_service_account" "cloudrun-sa" {
  account_id   = "${local.name_prefix}-sa"
  display_name = "Cloud Run service account for ${var.app_name}"
}

resource "google_secret_manager_secret" "app_api_keys" {
  secret_id = "${local.name_prefix}-app-api-keys"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "app_api_keys" {
  secret      = google_secret_manager_secret.app_api_keys.id
  secret_data = var.app_api_keys
}

resource "google_secret_manager_secret_iam_member" "app_api_keys_access" {
  secret_id = google_secret_manager_secret.app_api_keys.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.cloudrun-sa.email}"
}

resource "google_secret_manager_secret" "provider_api_keys" {
  secret_id = "${local.name_prefix}-provider-api-keys"

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_iam_member" "provider_api_keys_access" {
  secret_id = google_secret_manager_secret.provider_api_keys.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.cloudrun-sa.email}"
}

# Cloud Trace permissions
resource "google_project_iam_member" "cloudtrace" {
  project = var.project_id
  role    = "roles/cloudtrace.agent"
  member  = "serviceAccount:${google_service_account.cloudrun-sa.email}"
}

# Cloud Monitoring permissions
resource "google_project_iam_member" "monitoring" {
  project = var.project_id
  role    = "roles/monitoring.metricWriter"
  member  = "serviceAccount:${google_service_account.cloudrun-sa.email}"
}

# Cloud Monitoring Dashboard
resource "google_monitoring_dashboard" "main" {
  dashboard_json = jsonencode({
    displayName = "${var.app_name} - ${var.environment}"
    gridLayout = {
      columns = "2"
      widgets = [
        {
          title = "Request Count"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"cloud_run_revision\" AND resource.label.\"service_name\"=\"${google_cloud_run_service.main.name}\" AND metric.type=\"run.googleapis.com/request_count\""
                }
              }
            }]
          }
        },
        {
          title = "Response Latency"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"cloud_run_revision\" AND resource.label.\"service_name\"=\"${google_cloud_run_service.main.name}\" AND metric.type=\"run.googleapis.com/response_latencies\""
                }
              }
            }]
          }
        },
        {
          title = "CPU Utilization"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"cloud_run_revision\" AND resource.label.\"service_name\"=\"${google_cloud_run_service.main.name}\" AND metric.type=\"run.googleapis.com/container/cpu/utilizations\""
                }
              }
            }]
          }
        },
        {
          title = "Memory Utilization"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"cloud_run_revision\" AND resource.label.\"service_name\"=\"${google_cloud_run_service.main.name}\" AND metric.type=\"run.googleapis.com/container/memory/utilizations\""
                }
              }
            }]
          }
        }
      ]
    }
  })
}

# Outputs
output "service_url" {
  description = "URL of the Cloud Run service"
  value       = google_cloud_run_service.main.status[0].url
}

output "bucket_name" {
  description = "Name of the GCS bucket for artifacts"
  value       = google_storage_bucket.artifacts.name
}

output "app_secret_name" {
  description = "Name of the Secret Manager secret for MCP application API keys"
  value       = google_secret_manager_secret.app_api_keys.secret_id
}

output "provider_secret_name" {
  description = "Name of the separate Secret Manager secret for provider API keys"
  value       = google_secret_manager_secret.provider_api_keys.secret_id
}

output "service_account" {
  description = "Service account email"
  value       = google_service_account.cloudrun-sa.email
}
