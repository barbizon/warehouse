package httpapi

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"testing"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func generateTestVAPID() (string, string, error) { return webpush.GenerateVAPIDKeys() }

// testSubscriberKeys returns a browser-like p256dh public key and auth secret.
func testSubscriberKeys(t *testing.T) (string, string) {
	t.Helper()
	k, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	auth := make([]byte, 16)
	_, _ = rand.Read(auth)
	return base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes()), base64.RawURLEncoding.EncodeToString(auth)
}
