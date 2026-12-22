// Command taopo runs the service: the web page, the API, the couriers and the practice shop.
package main

import (
	"context"
	"log/slog"
	"net"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/ninoredoble/tao-po/internal/taopo"
)

func env(key, or string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return or
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	if err := run(log); err != nil {
		log.Error("stopped", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	port := env("PORT", "8090")
	app, err := taopo.New(ctx, taopo.Config{
		DatabaseURL:   env("DATABASE_URL", "postgres://taopo:taopo@localhost:5433/taopo"),
		PublicURL:     strings.TrimSuffix(env("PUBLIC_URL", env("RENDER_EXTERNAL_URL", "http://localhost:"+port)), "/"),
		PageURL:       os.Getenv("PAGE_URL"),
		WebDir:        env("WEB_DIR", "web/dist"),
		AllowLocal:    os.Getenv("ALLOW_LOCAL") == "1",
		BehindProxy:   os.Getenv("BEHIND_PROXY") == "1",
		VisitorHeader: os.Getenv("VISITOR_HEADER"),
		Log:           log,
	})
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", ":"+port)
	if err != nil {
		return err
	}
	log.Info("Tao Po is listening", "port", port)
	return app.Run(ctx, ln)
}
