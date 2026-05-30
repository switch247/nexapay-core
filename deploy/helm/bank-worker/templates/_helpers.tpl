{{-/*
Expand the name of the chart.
*/-}}
{{- define "bank-worker.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{-/*
Create a default fully qualified app name.
*/-}}
{{- define "bank-worker.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{-/*
Common labels
*/-}}
{{- define "bank-worker.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{ include "bank-worker.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{-/*
Selector labels
*/-}}
{{- define "bank-worker.selectorLabels" -}}
app.kubernetes.io/name: {{ include "bank-worker.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{-/*
Service account name
*/-}}
{{- define "bank-worker.serviceAccountName" -}}
{{- default .Values.serviceAccount.name .Release.Name }}-bank-worker
{{- end }}

{{-/*
Container port name
*/-}}
{{- define "bank-worker.containerPort" -}}
http
{{- end }}
