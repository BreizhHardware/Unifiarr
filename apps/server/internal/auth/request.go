package auth

import (
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
)

// ParseProxies reads a comma separated list of addresses or networks.
func ParseProxies(list string) ([]netip.Prefix, error) {
	var proxies []netip.Prefix
	for _, item := range strings.Split(list, ",") {
		if item = strings.TrimSpace(item); item == "" {
			continue
		}
		if address, err := netip.ParseAddr(item); err == nil {
			proxies = append(proxies, netip.PrefixFrom(address, address.BitLen()))
			continue
		}
		prefix, err := netip.ParsePrefix(item)
		if err != nil {
			return nil, err
		}
		proxies = append(proxies, prefix)
	}
	return proxies, nil
}

// clientAddress is the peer, or the address it forwards for when it is a trusted proxy.
func clientAddress(r *http.Request, proxies []netip.Prefix) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	trusted := func(value string) bool {
		address, err := netip.ParseAddr(value)
		return err == nil && slices.ContainsFunc(proxies, func(prefix netip.Prefix) bool {
			return prefix.Contains(address.Unmap())
		})
	}
	forwarded := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	// Read from the right: each trusted proxy appended the address it saw.
	for index := len(forwarded) - 1; index >= 0 && trusted(host); index-- {
		value := strings.TrimSpace(forwarded[index])
		if value == "" {
			break
		}
		host = value
	}
	return host
}

// secure reports whether the browser reaches us over HTTPS. A forged header only
// affects the cookie of the client that sends it.
func secure(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}
