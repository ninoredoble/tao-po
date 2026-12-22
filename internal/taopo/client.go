package taopo

import (
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"syscall"
	"time"
)

const answerTime = 10 * time.Second

var errPrivate = errors.New("that address is not on the public internet")

// Ranges that netip does not already class as private, loopback or link-local.
var reserved = func() (p []netip.Prefix) {
	for _, s := range []string{
		"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "198.18.0.0/15",
		"198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4",
		"64:ff9b::/96", "64:ff9b:1::/48", "100::/64", "2001::/23", "2001:db8::/32", "2002::/16", "fec0::/10",
	} {
		p = append(p, netip.MustParsePrefix(s))
	}
	return p
}()

func publicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, p := range reserved {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

// newClient makes the client that calls apps. People choose the URLs, so without a
// check they could aim the service at its own network. The check runs on the address
// actually being dialled, after DNS, so a name that changes its answer cannot slip by.
func newClient(allowLocal bool) *http.Client {
	d := &net.Dialer{Timeout: 5 * time.Second}
	if !allowLocal {
		d.Control = func(_, address string, _ syscall.RawConn) error {
			ap, err := netip.ParseAddrPort(address)
			if err != nil || !publicIP(ap.Addr()) {
				return errPrivate
			}
			return nil
		}
	}
	return &http.Client{
		Timeout: answerTime,
		Transport: &http.Transport{
			Proxy:                  nil,
			DialContext:            d.DialContext,
			ForceAttemptHTTP2:      true,
			TLSHandshakeTimeout:    5 * time.Second,
			MaxIdleConnsPerHost:    2,
			IdleConnTimeout:        30 * time.Second,
			MaxResponseHeaderBytes: 32 << 10,
		},
		// A redirect is an answer, not an order. Following it would resend the message elsewhere.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

func checkURL(raw string, allowLocal bool) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || len(raw) > 500 {
		return "", errors.New("That does not look like a web address. It should start with https://.")
	}
	if u.User != nil {
		return "", errors.New("Leave the user name and password out of the address.")
	}
	if allowLocal && u.Scheme == "http" {
		return u.String(), nil
	}
	if u.Scheme != "https" {
		return "", errors.New("The address has to start with https://.")
	}
	if p := u.Port(); p != "" && p != "443" && !allowLocal {
		return "", errors.New("Only the normal https port, 443, is allowed.")
	}
	if ip, err := netip.ParseAddr(u.Hostname()); err == nil && !allowLocal && !publicIP(ip) {
		return "", errors.New("That address is not on the public internet.")
	}
	u.Fragment = ""
	return u.String(), nil
}

// explain turns a failed call into words, without leaking network details.
func explain(err error) string {
	var dns *net.DNSError
	var timeout net.Error
	switch {
	case errors.Is(err, errPrivate):
		return "Address is not public"
	case errors.As(err, &dns):
		return "Address not found"
	case errors.As(err, &timeout) && timeout.Timeout():
		return "No answer in time"
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, syscall.ECONNRESET):
		return "Line dropped before an answer"
	case errors.Is(err, syscall.ECONNREFUSED):
		return "Connection refused"
	}
	return "Could not connect"
}

func explainStatus(code int) string {
	if code == http.StatusServiceUnavailable {
		return "Closed"
	}
	if t := http.StatusText(code); t != "" {
		return t
	}
	return fmt.Sprintf("Answered %d", code)
}
