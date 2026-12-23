package main

import (
	"github.com/barbizon/warehouse/backend/internal/config"
	"github.com/barbizon/warehouse/backend/internal/httpapi"
	"log"
	"os"
)

func main() {
	cfg := config.Load()
	if cfg.AppEnv == "production" && (len(cfg.SessionSecret) < 32 || cfg.AdminPassword == "") {
		log.Fatal("production requires SESSION_SECRET (32+ characters) and ADMIN_PASSWORD")
	}
	app, err := httpapi.New(cfg)
	if err != nil {
		log.Fatal(err)
	}
	addr := cfg.HTTPAddr
	if p := os.Getenv("PORT"); p != "" {
		addr = "0.0.0.0:" + p
	}
	log.Printf("warehouse API listening on %s", addr)
	log.Fatal(app.Listen(addr))
}
