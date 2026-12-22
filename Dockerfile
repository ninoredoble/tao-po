FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /taopo ./cmd/taopo

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /taopo /taopo
COPY --from=web /web/dist /web
ENV WEB_DIR=/web PORT=8090
EXPOSE 8090
ENTRYPOINT ["/taopo"]
