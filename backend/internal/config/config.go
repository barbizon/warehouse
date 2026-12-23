// Package config reads the API configuration from environment variables.
package config

import (
	"errors"
	"os"
	"strings"
)

type Config struct {
	AppEnv          string
	Addr            string
	DatabaseURL     string
	CORSOrigins     []string
	SessionSecret   string
	AdminUsername   string
	AdminPassword   string
	VAPIDPublicKey  string
	VAPIDPrivateKey string
	VAPIDSubject    string
	DefaultCurrency string
}

func Load() Config {
	addr := get("HTTP_ADDR", ":8080")
	if port := os.Getenv("PORT"); port != "" {
		addr = "0.0.0.0:" + port
	}
	origins := []string{}
	for _, o := range strings.Split(get("CORS_ORIGINS", "http://localhost:5173"), ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			origins = append(origins, o)
		}
	}
	return Config{
		AppEnv:          get("APP_ENV", "development"),
		Addr:            addr,
		DatabaseURL:     get("DATABASE_URL", "postgres://warehouse:warehouse@localhost:5432/warehouse?sslmode=disable"),
		CORSOrigins:     origins,
		SessionSecret:   get("SESSION_SECRET", "local-development-secret-change-me-please"),
		AdminUsername:   get("ADMIN_USERNAME", "admin"),
		AdminPassword:   os.Getenv("ADMIN_PASSWORD"),
		VAPIDPublicKey:  os.Getenv("VAPID_PUBLIC_KEY"),
		VAPIDPrivateKey: os.Getenv("VAPID_PRIVATE_KEY"),
		VAPIDSubject:    get("VAPID_SUBJECT", "mailto:admin@example.com"),
		DefaultCurrency: strings.ToUpper(get("DEFAULT_CURRENCY", "ILS")),
	}
}

func (c Config) Production() bool { return c.AppEnv == "production" }

// PushEnabled reports whether both VAPID keys are configured.
func (c Config) PushEnabled() bool { return c.VAPIDPublicKey != "" && c.VAPIDPrivateKey != "" }

// Validate rejects a production configuration that would run with unsafe defaults.
func (c Config) Validate() error {
	if !c.Production() {
		return nil
	}
	var problems []string
	if os.Getenv("DATABASE_URL") == "" {
		problems = append(problems, "DATABASE_URL is required")
	}
	if len(c.SessionSecret) < 32 || os.Getenv("SESSION_SECRET") == "" {
		problems = append(problems, "SESSION_SECRET must be set to at least 32 characters")
	}
	if len(c.AdminPassword) < 12 {
		problems = append(problems, "ADMIN_PASSWORD must be set to at least 12 characters")
	}
	for _, o := range c.CORSOrigins {
		if o == "*" {
			problems = append(problems, "CORS_ORIGINS must list exact origins in production, not *")
		}
	}
	if len(problems) > 0 {
		return errors.New("invalid production configuration: " + strings.Join(problems, "; "))
	}
	return nil
}

func get(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
