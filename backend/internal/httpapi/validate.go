package httpapi

import (
	"encoding/json"
	"fmt"
	"math"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
)

var (
	slugPattern     = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
	usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9._-]{3,40}$`)
	currencyPattern = regexp.MustCompile(`^[A-Z]{3}$`)
)

func parseBody(c *fiber.Ctx, v any) error {
	if err := json.Unmarshal(c.Body(), v); err != nil {
		return fiber.NewError(400, "invalid request body")
	}
	return nil
}

func isUUID(s string) bool {
	_, err := uuid.Parse(s)
	return err == nil && len(s) == 36
}

func badRequest(format string, args ...any) error {
	return fiber.NewError(400, fmt.Sprintf(format, args...))
}

func requiredText(field, v string, max int) (string, error) {
	v = strings.TrimSpace(v)
	if v == "" {
		return "", badRequest("%s is required", field)
	}
	return optionalText(field, v, max)
}

func optionalText(field, v string, max int) (string, error) {
	v = strings.TrimSpace(v)
	if utf8.RuneCountInString(v) > max {
		return "", badRequest("%s must be at most %d characters", field, max)
	}
	return v, nil
}

func normalizeEmail(v string) (string, error) {
	v = strings.ToLower(strings.TrimSpace(v))
	addr, err := mail.ParseAddress(v)
	if err != nil || addr.Address != v || len(v) > 200 {
		return "", badRequest("please enter a valid email address")
	}
	return v, nil
}

func checkPassword(pw string, min int) error {
	if utf8.RuneCountInString(pw) < min {
		return badRequest("password must be at least %d characters", min)
	}
	if len(pw) > 72 {
		return badRequest("password must be at most 72 bytes")
	}
	return nil
}

// imageURL accepts an uploaded image path or an absolute https URL.
func (s *Server) imageURL(field, v string) (string, error) {
	v = strings.TrimSpace(v)
	switch {
	case v == "":
		return "", nil
	case len(v) > 1000:
		return "", badRequest("%s is too long", field)
	case strings.HasPrefix(v, "/api/v1/images/") && isUUID(strings.TrimPrefix(v, "/api/v1/images/")):
		return v, nil
	case strings.HasPrefix(v, "https://"):
		return v, nil
	case !s.cfg.Production() && strings.HasPrefix(v, "http://"):
		return v, nil
	}
	return "", badRequest("%s must be an uploaded photo or an https:// link", field)
}

func checkPrice(p *float64) error {
	if p != nil && (*p < 0 || *p > 1e9 || math.IsNaN(*p)) {
		return badRequest("price must be a positive number")
	}
	return nil
}

func (s *Server) currency(v string) (string, error) {
	v = strings.ToUpper(strings.TrimSpace(v))
	if v == "" {
		return s.cfg.DefaultCurrency, nil
	}
	if !currencyPattern.MatchString(v) {
		return "", badRequest("currency must be a 3-letter code such as ILS")
	}
	return v, nil
}

func parseTime(field, v string, required bool) (*time.Time, error) {
	v = strings.TrimSpace(v)
	if v == "" {
		if required {
			return nil, badRequest("%s is required", field)
		}
		return nil, nil
	}
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return nil, badRequest("%s must be a date and time", field)
	}
	return &t, nil
}

func oneOf(field, v string, allowed ...string) error {
	for i := range allowed {
		if v == allowed[i] {
			return nil
		}
	}
	return badRequest("%s must be one of: %s", field, strings.Join(allowed, ", "))
}
