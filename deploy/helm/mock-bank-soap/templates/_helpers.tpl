{{-/*
Expand the name of the chart.
*/-}}
{{- define "mock-bank-soap.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{-/*
Create a default fully qualified app name.
*/-}}
{{- define "mock-bank-soap.fullname" -}}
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
{{- define "mock-bank-soap.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{ include "mock-bank-soap.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{-/*
Selector labels
*/-}}
{{- define "mock-bank-soap.selectorLabels" -}}
app.kubernetes.io/name: {{ include "mock-bank-soap.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{-/*
Service account name
*/-}}
{{- define "mock-bank-soap.serviceAccountName" -}}
{{- default .Values.serviceAccount.name .Release.Name }}-mock-bank-soap
{{- end }}

{{-/*
Container port name
*/-}}
{{- define "mock-bank-soap.containerPort" -}}
http
{{- end }}
