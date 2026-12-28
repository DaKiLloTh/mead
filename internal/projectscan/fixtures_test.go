package projectscan

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// repo makes a folder with these files, which are in the shape of real projects.
func repo(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "project")
	for name, text := range files {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// canary is in files the scan must never open. It must not appear in any answer.
const canary = "AKIAIOSFODNN7CANARY"

var nodeRepo = map[string]string{
	"package.json": `{
  "name": "web-app",
  "version": "1.0.0",
  "engines": { "node": ">=20 <23", "npm": ">=10" },
  "packageManager": "pnpm@9.12.0+sha512.abcdef",
  "scripts": { "dev": "vite", "test": "vitest" },
  "dependencies": { "react": "^18.3.1" }
}`,
	".nvmrc":    "v22.11.0\n",
	"README.md": "# web-app\n\n## Install\n\n```sh\nbrew install node pnpm\npnpm install\n```\n\nYou can also brew install things you like.\n",
}

var pythonRepo = map[string]string{
	"pyproject.toml": `[build-system]
requires = ["hatchling"]

[project]
name = "etl"
requires-python = ">=3.11,<4"
dependencies = ["pandas>=2", "psycopg2>=2.9"]

[tool.uv]
dev-dependencies = ["pytest"]
`,
	".python-version":  "3.12.4\n",
	"requirements.txt": "pandas==2.2.2\npsycopg2==2.9.9\n# comment\n-r base.txt\nrequests\n",
	"Makefile":         "test:\n\t@pytest -q\nfetch:\n\twget -q https://example.com/data.csv\n\tjq . data.json | head\n",
}

var railsRepo = map[string]string{
	"Gemfile": `source "https://rubygems.org"
ruby "3.3.4"
gem "rails", "~> 7.2"
gem "pg", "~> 1.5"
gem "redis"
`,
	".ruby-version": "ruby-3.3.4\n",
	"package.json":  `{"private": true, "engines": {"node": "22.x"}}`,
	"Dockerfile":    "FROM ruby:3.3.4-slim AS base\nFROM base AS build\nRUN apt-get update\n",
	"docker-compose.yml": `services:
  db:
    image: postgres:16-alpine
  cache:
    image: redis:7
  app:
    image: ghcr.io/acme/app:latest
    build: .
`,
}

var goRepo = map[string]string{
	"go.mod":    "module github.com/acme/tool\n\ngo 1.22\n\ntoolchain go1.22.3\n\nrequire github.com/spf13/cobra v1.8.0\n",
	"Makefile":  ".PHONY: lint\nlint:\n\tgolangci-lint run ./...\nproto:\n\tprotoc --go_out=. api.proto\n",
	"README.md": "# tool\n\n    $ brew install golangci-lint protobuf\n",
}

var rustRepo = map[string]string{
	"Cargo.toml":          "[package]\nname = \"fast\"\nversion = \"0.1.0\"\nedition = \"2021\"\nrust-version = \"1.75\"\n\n[dependencies]\nserde = \"1\"\n",
	"rust-toolchain.toml": "[toolchain]\nchannel = \"nightly-2024-05-01\"\ncomponents = [\"rustfmt\"]\n",
}

var toolVersionsRepo = map[string]string{
	".tool-versions": "nodejs 22.3.0\npython 3.12.1 3.11.2\nterraform 1.9.5 # infra\nunknown-tool 1\n",
	"mise.toml":      "[tools]\nnode = \"22\"\ngo = \"latest\"\n",
}

var monorepo = map[string]string{
	"package.json":                      `{"private": true, "workspaces": ["packages/*"], "engines": {"node": ">=20"}}`,
	"packages/web/package.json":         `{"name": "web", "engines": {"node": "^20 || ^22"}}`,
	"packages/api/go.mod":               "module api\n\ngo 1.21\n",
	"packages/api/Dockerfile":           "FROM golang:1.21-alpine\n",
	"packages/ml/pyproject.toml":        "[tool.poetry]\nname = \"ml\"\n\n[tool.poetry.dependencies]\npython = \"^3.10\"\n",
	"packages/deep/x/go.mod":            "module deep\n\ngo 1.10\n",
	"node_modules/leftpad/package.json": `{"engines": {"node": "0.10"}}`,
	"README.md":                         "# monorepo\n",
	"packages/web/README.md":            "# web\n\nbrew install nothing-here\n",
}

var secretRepo = map[string]string{
	"package.json":     `{"engines": {"node": "22"}}`,
	".env":             "AWS_ACCESS_KEY_ID=" + canary + "\n",
	".env.production":  "TOKEN=" + canary + "\n",
	".env.local":       "TOKEN=" + canary + "\n",
	".npmrc":           "//registry.npmjs.org/:_authToken=" + canary + "\n",
	"server.pem":       "-----BEGIN PRIVATE KEY-----\n" + canary + "\n",
	"id_rsa":           canary,
	"credentials.json": `{"key": "` + canary + `"}`,
	"web/.env":         "X=" + canary + "\n",
}

func hasTool(res *Result, tool string) bool {
	for _, r := range res.Requirements {
		if r.Tool == tool {
			return true
		}
	}
	return false
}

func versionOf(res *Result, tool, file string) string {
	for _, r := range res.Requirements {
		if r.Tool == tool && r.File == file {
			return r.Version
		}
	}
	return "?"
}

func fileNames(res *Result) string {
	var names []string
	for _, f := range res.Files {
		names = append(names, f.Path)
	}
	return strings.Join(names, " ")
}
