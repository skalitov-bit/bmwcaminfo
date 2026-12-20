package main

import (
	"crypto/tls"
	"crypto/x509"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestClock(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) }))
	defer srv.Close()
	pool := x509.NewCertPool()
	leaf := srv.Certificate()
	pool.AddCert(leaf)
	when := time.Date(2026, 12, 20, 12, 5, 0, 0, time.UTC)
	for _, tc := range []struct {
		name string
		date time.Time
		pool *x509.CertPool
		host string
		ok   bool
	}{
		{"MGU2179", time.Date(2179, 6, 5, 0, 0, 0, 0, time.UTC), pool, "", false},
		{"phone", when, pool, "", true},
		{"expired", leaf.NotAfter.Add(time.Hour), pool, "", false},
		{"early", leaf.NotBefore.Add(-time.Hour), pool, "", false},
		{"wrongHost", when, pool, "github.com", false},
		{"unknownCA", when, x509.NewCertPool(), "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := config(tc.pool, tc.date)
			cfg.ServerName = tc.host
			tr := &http.Transport{TLSClientConfig: cfg, DisableKeepAlives: true}
			req, _ := http.NewRequest("GET", srv.URL, nil)
			res, err := tr.RoundTrip(req)
			if res != nil {
				res.Body.Close()
			}
			if (err == nil) != tc.ok {
				t.Fatal(err)
			}
			if cfg.InsecureSkipVerify || cfg.MinVersion < tls.VersionTLS12 {
				t.Fatal("TLS config")
			}
		})
	}
}
func TestRestrictions(t *testing.T) {
	for _, in := range []input{
		{"elsewhere.invalid", "/", "8.8.8.8", 1797765600000},
		{"github.com", "https://elsewhere.invalid/", "8.8.8.8", 1797765600000},
		{"github.com", "/", "127.0.0.1", 1797765600000},
		{"github.com", "/", "8.8.8.8", 0},
	} {
		if download(in, io.Discard) == nil {
			t.Fatal(in)
		}
	}
}

func TestServerDate(t *testing.T) {
	when := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	if checkDate(when.Format(http.TimeFormat), when) != nil || checkDate("", when) == nil || checkDate(when.Format(http.TimeFormat), when.AddDate(0, 0, 2)) == nil {
		t.Fatal("server time check")
	}
}
