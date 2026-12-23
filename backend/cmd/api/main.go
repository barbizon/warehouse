package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/barbizon/warehouse/backend/internal/config"
	"github.com/barbizon/warehouse/backend/internal/db"
	"github.com/barbizon/warehouse/backend/internal/httpapi"
	_ "time/tzdata" // Asia/Jerusalem for notification times, also where the host has no zoneinfo
)

func main() {
	cfg := config.Load()
	if err := cfg.Validate(); err != nil {
		log.Fatal(err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()
	if err = db.Migrate(ctx, pool); err != nil {
		log.Fatal(err)
	}
	srv := httpapi.NewServer(cfg, pool)
	if err = srv.EnsureSuperadmin(ctx); err != nil {
		log.Fatal(err)
	}
	go srv.RunNotifier(ctx)

	app := srv.App()
	go func() {
		<-ctx.Done()
		log.Printf("shutting down")
		_ = app.ShutdownWithTimeout(10 * time.Second)
	}()
	log.Printf("warehouse API listening on %s (env=%s, push=%v)", cfg.Addr, cfg.AppEnv, cfg.PushEnabled())
	if err = app.Listen(cfg.Addr); err != nil {
		log.Fatal(err)
	}
}
