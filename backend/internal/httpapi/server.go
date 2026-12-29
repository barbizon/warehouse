// Package httpapi exposes the warehouse REST API.
package httpapi

import (
	"context"
	"errors"
	"log"
	"strings"
	"time"

	"github.com/barbizon/warehouse/backend/internal/config"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/cors"
	"github.com/gofiber/fiber/v2/middleware/limiter"
	"github.com/gofiber/fiber/v2/middleware/logger"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/valyala/fasthttp"
)

const maxImageBytes = 5 * 1024 * 1024

type Server struct {
	db     *pgxpool.Pool
	cfg    config.Config
	wakeup chan struct{}
}

func NewServer(cfg config.Config, pool *pgxpool.Pool) *Server {
	return &Server{db: pool, cfg: cfg, wakeup: make(chan struct{}, 1)}
}

// App builds the Fiber application with every route.
func (s *Server) App() *fiber.App {
	app := fiber.New(fiber.Config{
		AppName:      "Warehouse API",
		ReadTimeout:  20 * time.Second,
		WriteTimeout: 30 * time.Second,
		BodyLimit:    maxImageBytes + 512*1024,
		ErrorHandler: errorHandler,
	})
	// A backup upload is far larger than anything else the API accepts.
	app.Server().HeaderReceived = func(h *fasthttp.RequestHeader) fasthttp.RequestConfig {
		var cfg fasthttp.RequestConfig
		uri := string(h.RequestURI())
		if strings.HasPrefix(uri, "/api/v1/backup/") {
			cfg.WriteTimeout = 5 * time.Minute
		}
		if uri == "/api/v1/platform/backup" && len(h.Peek(fiber.HeaderAuthorization)) > 0 {
			cfg = fasthttp.RequestConfig{MaxRequestBodySize: maxBackupBytes, ReadTimeout: 5 * time.Minute, WriteTimeout: 5 * time.Minute}
		}
		return cfg
	}
	app.Use(logger.New(logger.Config{Format: "${status} ${method} ${path} ${latency}\n"}))
	app.Use(func(c *fiber.Ctx) error {
		c.Set("X-Content-Type-Options", "nosniff")
		c.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Set("X-Frame-Options", "DENY")
		if s.cfg.Production() {
			c.Set("Strict-Transport-Security", "max-age=31536000")
		}
		return c.Next()
	})
	app.Use(cors.New(cors.Config{
		AllowOrigins: strings.Join(s.cfg.CORSOrigins, ","),
		AllowHeaders: "Authorization, Content-Type, X-Device-Id",
		AllowMethods: "GET,POST,PUT,PATCH,DELETE,OPTIONS",
		MaxAge:       600,
	}))

	app.Get("/health", s.health)
	app.Get("/share/item/:id", s.shareItem)
	app.Get("/share/sale/:id", s.shareSale)

	api := app.Group("/api/v1", s.optionalAuth)
	authLimit := limiter.New(limiter.Config{Max: 20, Expiration: time.Minute, KeyGenerator: clientIP,
		LimitReached: func(c *fiber.Ctx) error { return fiber.NewError(429, "too many attempts, try again in a minute") }})

	api.Get("/warehouses", s.listWarehouses)
	api.Get("/warehouses/:slug", s.getWarehouse)
	api.Get("/warehouses/:slug/rating", s.getRating)
	api.Get("/warehouses/:slug/hours", s.warehouseHours)
	api.Get("/hours", s.allHours)
	api.Get("/collections", s.listCollections)
	api.Put("/warehouses/:slug/rating", s.requireVisitor, s.rateWarehouse)
	api.Get("/warehouses/:slug/events", s.warehouseEvents)
	api.Get("/warehouses/:slug/items", s.warehouseItems)
	api.Get("/warehouses/:slug/categories", s.warehouseCategories)
	api.Get("/events/upcoming", s.upcomingEvents)
	api.Get("/events/:id", s.getEvent)
	api.Get("/items", s.allItems)
	api.Get("/search", s.search)
	api.Get("/items/:id", s.getItem)
	api.Post("/items/:id/discount-used", authLimit, s.discountUsed)
	api.Put("/items/:id/favorite", s.setFavorite)
	api.Delete("/items/:id/favorite", s.setFavorite)
	api.Get("/images/:id", s.getImage)
	api.Get("/backup/photos", s.downloadPhotos)

	api.Post("/auth/register", authLimit, s.register)
	api.Post("/auth/login", authLimit, s.login)
	api.Get("/auth/me", s.requireAny, s.me)
	api.Put("/auth/password", authLimit, s.requireAny, s.changePassword)
	api.Delete("/me", authLimit, s.requireAny, s.deleteAccount)
	api.Post("/me/store-application", s.requireAny, s.applyForStore)
	api.Get("/me/store-application", s.requireAny, s.myStoreApplication)
	api.Put("/me/warehouse", s.requireStaff, s.switchWarehouse)
	api.Put("/me/avatar", s.requireAny, s.setAvatar)
	api.Delete("/me/avatar", s.requireAny, s.removeAvatar)

	// Per-route middleware: a Group("") would apply requireVisitor to every later /api/v1 route.
	api.Put("/events/:id/rsvp", s.requireVisitor, s.rsvp)
	api.Delete("/events/:id/rsvp", s.requireVisitor, s.clearRSVP)
	api.Post("/requests", s.requireVisitor, s.createRequest)
	api.Get("/me/requests", s.requireVisitor, s.myRequests)
	api.Post("/images", s.requireAny, s.uploadUserImage)
	api.Get("/me/items", s.requireAny, s.myItems)
	api.Post("/me/items", s.sellerScope, s.createItem)
	api.Put("/me/items/:id", s.sellerScope, s.updateItem)
	api.Patch("/me/items/:id/status", s.sellerScope, s.setItemStatus)
	api.Delete("/me/items/:id", s.sellerScope, s.deleteItem)
	api.Put("/me/items/questions/:id/reply", s.sellerScope, s.replyRequest)
	api.Post("/push/subscriptions", s.requireAny, s.subscribePush)
	api.Delete("/push/subscriptions", s.requireAny, s.unsubscribePush)
	api.Post("/push/test", s.requireAny, s.testPush)
	api.Get("/me/notifications", s.requireAny, s.myNotifyPrefs)
	api.Put("/me/notifications/:kind", s.requireAny, s.setMyNotifyPref)

	staff := api.Group("/admin", s.requireStaff)
	staff.Post("/images", s.uploadImage)
	staff.Get("/requests", s.staffRequests)
	staff.Get("/requests/unseen", s.unseenRequests)
	staff.Post("/requests/seen", s.markRequestsSeen)
	staff.Put("/requests/:id/reply", s.replyRequest)
	staff.Patch("/requests/:id/status", s.setRequestStatus)
	wh := staff.Group("/warehouses/:wid", s.warehouseScope)
	wh.Get("", s.adminWarehouse)
	wh.Put("", s.updateWarehouse)
	wh.Get("/usage", s.warehouseUsage)
	wh.Post("/plan-request", s.createPlanRequest)
	wh.Get("/hours", s.adminHours)
	wh.Put("/hours", s.setHours)
	wh.Get("/events", s.adminEvents)
	wh.Post("/events", s.createEvent)
	wh.Put("/events/:id", s.updateEvent)
	wh.Delete("/events/:id", s.deleteEvent)
	wh.Get("/events/:id/attendance", s.eventAttendance)
	tasks := wh.Group("/tasks", s.tasksAllowed)
	tasks.Get("", s.taskPlans)
	tasks.Post("", s.createTaskPlan)
	tasks.Get("/:plan", s.getTaskPlan)
	tasks.Put("/:plan", s.updateTaskPlan)
	tasks.Delete("/:plan", s.deleteTaskPlan)
	tasks.Put("/:plan/order", s.orderTaskSteps)
	tasks.Post("/:plan/steps", s.createTaskStep)
	tasks.Put("/:plan/steps/:step", s.updateTaskStep)
	tasks.Delete("/:plan/steps/:step", s.deleteTaskStep)
	tasks.Post("/:plan/steps/:step/notes", s.saveTaskNote)
	tasks.Put("/:plan/steps/:step/notes/:update", s.saveTaskNote)
	wh.Get("/items", s.adminItems)
	wh.Post("/items", s.createItem)
	wh.Put("/items/:id", s.updateItem)
	wh.Patch("/items/:id/status", s.setItemStatus)
	wh.Delete("/items/:id", s.deleteItem)

	platform := api.Group("/platform", s.requireStaff, s.requireSuperadmin)
	platform.Get("/backup", s.exportBackup)
	platform.Post("/backup", s.importBackup)
	platform.Post("/backup/photos-link", s.photosLink)
	platform.Get("/warehouses", s.platformWarehouses)
	platform.Get("/dashboard", s.platformDashboard)
	platform.Put("/dashboard/quiet-days", s.setQuietDays)
	platform.Post("/warehouses", s.createWarehouse)
	platform.Patch("/warehouses/:id/active", s.setWarehouseActive)
	platform.Patch("/warehouses/:id/notify", s.setWarehouseNotify)
	platform.Patch("/warehouses/:id/tasks", s.setWarehouseTasks)
	platform.Get("/staff", s.listStaff)
	platform.Post("/staff", s.createStaff)
	platform.Put("/staff/:id/password", s.resetStaffPassword)
	platform.Post("/staff/:id/warehouses", s.addStaffWarehouse)
	platform.Delete("/staff/:id/warehouses/:wid", s.removeStaffWarehouse)
	platform.Delete("/staff/:id", s.deleteStaff)
	platform.Patch("/staff/:id/locked", s.setLocked("staff_accounts"))
	platform.Get("/visitors", s.listVisitors)
	platform.Patch("/visitors/:id/locked", s.setLocked("visitors"))
	platform.Get("/store-applications", s.storeApplications)
	platform.Get("/warehouses/:id/limits", s.platformWarehouseLimits)
	platform.Put("/warehouses/:id/limits", s.setWarehouseLimits)
	platform.Patch("/warehouses/:id/trusted", s.setWarehouseTrusted)
	platform.Get("/plans", s.warehousePlans)
	platform.Get("/user_items", s.getUserItems)
	platform.Put("/user_items", s.setUserItems)
	platform.Get("/pending-items", s.pendingItems)
	platform.Post("/pending-items/:id/approve", s.approveItem)
	platform.Post("/pending-items/:id/decline", s.declineItem)
	platform.Get("/business", s.getBusiness)
	platform.Put("/business", s.setBusiness)
	platform.Get("/trial", s.getTrialDays)
	platform.Put("/trial", s.setTrialDays)
	platform.Get("/trials", s.listTrials)
	platform.Put("/warehouses/:id/trial", s.setTrial)
	platform.Get("/plan-requests", s.planRequests)
	platform.Post("/plan-requests/:id/approve", s.approvePlanRequest)
	platform.Post("/plan-requests/:id/decline", s.declinePlanRequest)
	platform.Get("/notifications", s.listNotifySettings)
	platform.Put("/notifications/:kind", s.setNotifySetting)
	platform.Get("/plan-defs", s.planDefs)
	platform.Get("/promotions", s.listPromotions)
	platform.Post("/promotions", s.createPromotion)
	platform.Put("/promotions/:id", s.updatePromotion)
	platform.Delete("/promotions/:id", s.deletePromotion)
	platform.Post("/collections", s.createCollection)
	platform.Put("/collections/:id", s.updateCollection)
	platform.Delete("/collections/:id", s.deleteCollection)
	platform.Put("/plan-defs/:key", s.setPlanDef)
	platform.Patch("/warehouses/:id/plan", s.setWarehousePlan)
	platform.Post("/store-applications/:id/approve", s.approveStoreApplication)
	platform.Post("/store-applications/:id/decline", s.declineStoreApplication)
	return app
}

func (s *Server) health(c *fiber.Ctx) error {
	ctx, cancel := context.WithTimeout(c.UserContext(), 3*time.Second)
	defer cancel()
	if err := s.db.Ping(ctx); err != nil {
		log.Printf("health: database ping failed: %v", err)
		return c.Status(503).JSON(fiber.Map{"status": "degraded", "service": "warehouse-api", "database": "unreachable"})
	}
	return c.JSON(fiber.Map{"status": "ok", "service": "warehouse-api", "database": "ok", "push": s.cfg.PushEnabled()})
}

// errorHandler returns every error as {"error": "..."}; unexpected errors are logged and hidden from the client.
func errorHandler(c *fiber.Ctx, err error) error {
	code, msg := fiber.StatusInternalServerError, "internal server error"
	var fe *fiber.Error
	if errors.As(err, &fe) {
		code, msg = fe.Code, fe.Message
	} else {
		log.Printf("ERROR %s %s: %v", c.Method(), c.Path(), err)
	}
	return c.Status(code).JSON(fiber.Map{"error": msg})
}

// clientIP uses the last X-Forwarded-For entry, which Render's proxy appends and a client cannot forge.
func clientIP(c *fiber.Ctx) string {
	if xff := c.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[len(parts)-1])
	}
	return c.IP()
}
