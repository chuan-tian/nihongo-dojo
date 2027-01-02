.PHONY: openapi openapi-bundle openapi-go openapi-ts build-frontend build run dev-frontend test docker-up docker-down cf-stage cf-publish cf-deploy

openapi-bundle:
	cd src/backend && redocly bundle internal/api/openapi/openapi.yaml -o internal/api/openapi/bundled.yaml

openapi-go:
	cd src/backend/internal/api/openapi && go generate ./...

openapi-ts:
	cd src/frontend && npm run gen:api

openapi: openapi-bundle openapi-go openapi-ts

build-frontend:
	cd src/frontend && npm run build

build: build-frontend
	mkdir -p dist src/backend/bin
	cd src/backend && CGO_ENABLED=0 go build -ldflags="-s -w" -o bin/nihongo_dojo ./cmd/nihongo_dojo
	cp src/backend/bin/nihongo_dojo dist/nihongo-dojo

run:
	cd src/backend && go run ./cmd/nihongo_dojo -addr :8787 -data ../../data -web ../frontend/dist -db ../../data/nihongo.db

dev-frontend:
	cd src/frontend && npm run dev

test:
	cd src/backend && go test -v ./...

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down

cf-stage:
	bash ./scripts/prepare_cloudflare_pages.sh

cf-publish:
	npx --yes wrangler pages deploy dist-cf --project-name ct-nihongo-dojo --branch main

cf-deploy: cf-stage cf-publish
