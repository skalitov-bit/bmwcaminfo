// One HTTPS GET for ID7. Only TLS sees the time explicitly confirmed by the driver.
// The parent resolves the uplink, validates each redirect and checks file hashes.
package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"time"
)

//go:embed roots.pem
var roots []byte

type input struct {
	Host, Path, IP string
	Millis         int64
}
type metadata struct {
	Status   int
	Length   int64
	Location string
}

func config(pool *x509.CertPool, confirmed time.Time) *tls.Config {
	start := time.Now()
	return &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12,
		Time: func() time.Time { return confirmed.Add(time.Since(start)) }}
}

// Reject an accidentally confirmed stale date. The authenticated response is a
// consistency check only, never the source of the TLS clock.
var mismatch = errors.New("date disagreement")

func checkDate(value string, confirmed time.Time) error {
	server, err := http.ParseTime(value)
	if err != nil || server.Sub(confirmed).Abs() > 24*time.Hour {
		return mismatch
	}
	return nil
}

func download(in input, out io.Writer) error {
	switch in.Host {
	case "github.com", "raw.githubusercontent.com", "release-assets.githubusercontent.com":
	default:
		return errors.New("host")
	}
	ip := net.ParseIP(in.IP)
	u, err := url.ParseRequestURI(in.Path)
	if ip == nil || !ip.IsGlobalUnicast() || ip.IsPrivate() || err != nil || u.IsAbs() || u.Host != "" || len(in.Path) == 0 || len(in.Path) > 16384 || in.Path[0] != '/' {
		return errors.New("target")
	}
	u.Scheme = "https"
	u.Host = in.Host
	instant := time.UnixMilli(in.Millis).UTC()
	if instant.Year() < 2026 || instant.Year() > 2099 {
		return errors.New("clock")
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(roots) {
		return errors.New("roots")
	}
	d := net.Dialer{Timeout: 12 * time.Second}
	tr := &http.Transport{DisableCompression: true, DisableKeepAlives: true, TLSHandshakeTimeout: 12 * time.Second, ResponseHeaderTimeout: 15 * time.Second, MaxResponseHeaderBytes: 65536,
		TLSClientConfig: config(pool, instant), DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			return d.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), "443"))
		}}
	req, err := http.NewRequest("GET", u.String(), nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "SpeedCAM-ID7/1")
	req.Header.Set("Cache-Control", "no-cache")
	req.Header.Set("Accept", "application/octet-stream")
	// RoundTrip never follows redirects. No cookies, proxy, credentials or other URLs.
	res, err := tr.RoundTrip(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if err := checkDate(res.Header.Get("Date"), instant); err != nil {
		return err
	}
	if err = json.NewEncoder(out).Encode(metadata{res.StatusCode, res.ContentLength, res.Header.Get("Location")}); err != nil {
		return err
	}
	if res.StatusCode != 200 {
		return nil
	}
	_, err = io.Copy(out, res.Body)
	return err
}
func main() {
	var in input
	if json.NewDecoder(io.LimitReader(os.Stdin, 32768)).Decode(&in) != nil {
		os.Exit(2)
	}
	if err := download(in, os.Stdout); err != nil {
		code := "DATE_DOWNLOAD_NETWORK"
		var cert *tls.CertificateVerificationError
		if err == mismatch {
			code = "DATE_DOWNLOAD_CLOCK"
		} else if errors.As(err, &cert) {
			code = "DATE_DOWNLOAD_CERTIFICATE"
		}
		fmt.Fprintln(os.Stderr, code)
		os.Exit(1)
	}
}
