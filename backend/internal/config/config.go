package config

import "os"

type Config struct{ AppEnv, HTTPAddr, DatabaseURL, CORSOrigins, SessionSecret, AdminUsername, AdminPassword, VAPIDPublicKey, VAPIDPrivateKey, VAPIDSubject string }

func Load() Config {
	return Config{AppEnv: get("APP_ENV", "development"), HTTPAddr: get("HTTP_ADDR", ":8080"), DatabaseURL: get("DATABASE_URL", "postgres://warehouse:warehouse@localhost:5432/warehouse?sslmode=disable"), CORSOrigins: get("CORS_ORIGINS", "http://localhost:5173"), SessionSecret: get("SESSION_SECRET", "local-development-secret-change-me"), AdminUsername: get("ADMIN_USERNAME", "admin"), AdminPassword: get("ADMIN_PASSWORD", ""), VAPIDPublicKey: get("VAPID_PUBLIC_KEY", ""), VAPIDPrivateKey: get("VAPID_PRIVATE_KEY", ""), VAPIDSubject: get("VAPID_SUBJECT", "mailto:admin@example.com")}
}
func get(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
