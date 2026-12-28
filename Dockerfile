# Stage 1: Build React PWA frontend (src/frontend)
FROM node:22-alpine AS frontend-builder
WORKDIR /app/src/frontend
COPY src/frontend/package*.json ./
RUN npm ci
COPY src/frontend/ ./
RUN npm run build

# Stage 2: Build Go OpenAPI server binary (src/backend, zero CGO)
FROM golang:1.26-alpine AS backend-builder
WORKDIR /app/src/backend
COPY src/backend/go.mod src/backend/go.sum ./
RUN go mod download
COPY src/backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /nihongo_dojo ./cmd/nihongo_dojo

# Stage 3: Minimal runtime image (~25 MB)
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=backend-builder /nihongo_dojo /app/nihongo_dojo
COPY --from=frontend-builder /app/src/frontend/dist /app/src/frontend/dist
EXPOSE 8787
ENTRYPOINT ["/app/nihongo_dojo", "-addr", ":8787", "-data", "/app/data", "-web", "/app/src/frontend/dist", "-db", "/app/data/nihongo.db"]
