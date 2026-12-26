package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

// Push texts are stored for every site language; each device gets the language it subscribed with.
type pushText struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

type pushPayload struct {
	URL  string              `json:"url"`
	Text map[string]pushText `json:"text"`
}

const defaultLang = "en"

var israelTime = mustLocation("Asia/Jerusalem")

func mustLocation(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		return time.UTC
	}
	return loc
}

// forDevice renders the JSON the service worker shows: {title, body, url} in lang, falling back to English.
func (p pushPayload) forDevice(lang string) ([]byte, error) {
	text, ok := p.Text[lang]
	if !ok {
		text = p.Text[defaultLang]
	}
	return json.Marshal(struct {
		Title string `json:"title"`
		Body  string `json:"body"`
		URL   string `json:"url"`
	}{text.Title, text.Body, p.URL})
}

const maxPushAttempts = 5

// enqueue stores one notification job per visitor; delivery happens in the background worker.
// kind is the notification kind: people who switched it off for themselves are skipped ("" = always sent, e.g. the device test).
func (s *Server) enqueue(ctx context.Context, kind string, visitorIDs []string, p pushPayload) error {
	return s.queueJobs(ctx, kind, "visitor_id", visitorIDs, p)
}

// enqueueStaff stores one notification job per staff account.
func (s *Server) enqueueStaff(ctx context.Context, kind string, staffIDs []string, p pushPayload) error {
	return s.queueJobs(ctx, kind, "staff_id", staffIDs, p)
}

func (s *Server) queueJobs(ctx context.Context, kind, column string, ids []string, p pushPayload) error {
	if len(ids) == 0 {
		return nil
	}
	payload, err := json.Marshal(p)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(ctx, `INSERT INTO notification_jobs(`+column+`, payload) SELECT id, $2::jsonb FROM unnest($1::uuid[]) AS id
		WHERE NOT EXISTS (SELECT 1 FROM notification_prefs n WHERE n.kind=$3 AND NOT n.enabled AND (n.`+column+`=id
			OR ('`+column+`'='visitor_id' AND n.staff_id=(SELECT v.staff_id FROM visitors v WHERE v.id=id))))`, ids, payload, kind)
	if err != nil {
		return err
	}
	select {
	case s.wakeup <- struct{}{}:
	default:
	}
	return nil
}

// RunNotifier delivers queued push notifications until ctx is cancelled.
func (s *Server) RunNotifier(ctx context.Context) {
	if !s.cfg.PushEnabled() {
		log.Printf("push: VAPID keys not configured, notifications stay queued")
		return
	}
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		s.ProcessNotifications(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-s.wakeup:
		}
	}
}

type pushJob struct {
	id        string
	visitorID *string
	staffID   *string
	payload   pushPayload
	attempts  int
}

// ProcessNotifications sends every due job once.
func (s *Server) ProcessNotifications(ctx context.Context) {
	rows, err := s.db.Query(ctx, `UPDATE notification_jobs SET attempts=attempts+1, next_attempt_at=now() + interval '10 minutes'
		WHERE id IN (SELECT id FROM notification_jobs WHERE status='pending' AND next_attempt_at<=now() ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED)
		RETURNING id::text, visitor_id::text, staff_id::text, payload::text, attempts`)
	if err != nil {
		log.Printf("push: claim jobs: %v", err)
		return
	}
	var jobs []pushJob
	for rows.Next() {
		var j pushJob
		var payload string
		if err = rows.Scan(&j.id, &j.visitorID, &j.staffID, &payload, &j.attempts); err != nil {
			break
		}
		if err = json.Unmarshal([]byte(payload), &j.payload); err != nil {
			break
		}
		jobs = append(jobs, j)
	}
	rows.Close()
	if err == nil {
		err = rows.Err()
	}
	if err != nil {
		log.Printf("push: read jobs: %v", err)
	}
	for i := range jobs {
		s.deliver(ctx, jobs[i])
	}
}

type pushSub struct{ endpoint, p256dh, auth, lang string }

func (s *Server) deliver(ctx context.Context, j pushJob) {
	rows, err := s.db.Query(ctx, `SELECT endpoint, p256dh, auth, lang FROM push_subscriptions WHERE visitor_id=$1 OR staff_id=$2
		OR staff_id=(SELECT staff_id FROM visitors WHERE id=$1)`, j.visitorID, j.staffID)
	if err != nil {
		s.finishJob(ctx, j, "pending", err.Error())
		return
	}
	var subs []pushSub
	for rows.Next() {
		var sub pushSub
		if err = rows.Scan(&sub.endpoint, &sub.p256dh, &sub.auth, &sub.lang); err == nil {
			subs = append(subs, sub)
		}
	}
	rows.Close()
	if len(subs) == 0 {
		s.finishJob(ctx, j, "no_devices", "")
		return
	}
	sent, failures := 0, []string{}
	for i := range subs {
		if err = s.send(ctx, j.payload, subs[i]); err != nil {
			failures = append(failures, err.Error())
			continue
		}
		sent++
	}
	switch {
	case sent > 0:
		s.finishJob(ctx, j, "sent", strings.Join(failures, "; "))
	case j.attempts >= maxPushAttempts:
		s.finishJob(ctx, j, "failed", strings.Join(failures, "; "))
	default:
		s.finishJob(ctx, j, "pending", strings.Join(failures, "; "))
	}
}

func (s *Server) send(ctx context.Context, p pushPayload, sub pushSub) error {
	payload, err := p.forDevice(sub.lang)
	if err != nil {
		return err
	}
	resp, err := webpush.SendNotificationWithContext(ctx, payload, &webpush.Subscription{
		Endpoint: sub.endpoint, Keys: webpush.Keys{P256dh: sub.p256dh, Auth: sub.auth},
	}, &webpush.Options{
		// webpush-go adds the "mailto:" scheme itself.
		Subscriber:      strings.TrimPrefix(s.cfg.VAPIDSubject, "mailto:"),
		VAPIDPublicKey:  s.cfg.VAPIDPublicKey,
		VAPIDPrivateKey: s.cfg.VAPIDPrivateKey,
		TTL:             24 * 3600,
		Urgency:         webpush.UrgencyHigh,
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
	if resp.StatusCode == 404 || resp.StatusCode == 410 {
		// The browser dropped this subscription: forget it.
		_, _ = s.db.Exec(ctx, `DELETE FROM push_subscriptions WHERE endpoint=$1`, sub.endpoint)
		return fmt.Errorf("subscription expired (%d)", resp.StatusCode)
	}
	if resp.StatusCode >= 300 {
		return fmt.Errorf("push service %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func (s *Server) finishJob(ctx context.Context, j pushJob, status, lastErr string) {
	if lastErr != "" {
		log.Printf("push: job %s (%s, attempt %d): %s", j.id, status, j.attempts, lastErr)
	}
	backoff := time.Duration(j.attempts*j.attempts) * time.Minute
	_, err := s.db.Exec(ctx, `UPDATE notification_jobs SET status=$2, last_error=$3, next_attempt_at=now() + make_interval(secs => $4) WHERE id=$1`,
		j.id, status, truncate(lastErr, 1000), backoff.Seconds())
	if err != nil {
		log.Printf("push: update job %s: %v", j.id, err)
	}
}
