package config

import "testing"

func TestValidateProduction(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://x")
	t.Setenv("SESSION_SECRET", "short")
	t.Setenv("APP_ENV", "production")
	t.Setenv("ADMIN_PASSWORD", "weak")
	t.Setenv("CORS_ORIGINS", "*")
	if err := Load().Validate(); err == nil {
		t.Fatal("weak production config accepted")
	}
	t.Setenv("SESSION_SECRET", "0123456789abcdef0123456789abcdef")
	t.Setenv("ADMIN_PASSWORD", "a-long-admin-password")
	t.Setenv("CORS_ORIGINS", "https://a.example/, https://b.example")
	cfg := Load()
	if err := cfg.Validate(); err != nil {
		t.Fatal(err)
	}
	if len(cfg.CORSOrigins) != 2 || cfg.CORSOrigins[0] != "https://a.example" {
		t.Fatalf("origins = %v", cfg.CORSOrigins)
	}
}
