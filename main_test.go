package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

const payload = `{"version":1,"name":"Hill loop","paths":[{"points":{"type":"LineString","coordinates":[[35.2,31.8,710],[35.21,31.81,700]]},"instructions":[{"sign":4,"text":"Arrive","interval":[1,1]}]}]}`

func fixture(t *testing.T) *planner {
	db, err := openDB(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &planner{db, "https://planner.example:8443", "", 15 * time.Minute, time.Now}
}

func request(h http.Handler, method, path, data string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(data))
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestTransfer(t *testing.T) {
	p := fixture(t)
	now := time.Unix(10000, 0)
	p.now = func() time.Time { return now }
	h := p.handler()
	w := request(h, "POST", "/api/routes", payload)
	var result struct {
		URL       string
		ExpiresAt time.Time
	}
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &result) != nil || !result.ExpiresAt.Equal(now.Add(p.ttl)) || !strings.HasPrefix(result.URL, p.origin+"/r/") {
		t.Fatal(w.Body.String())
	}
	token := strings.TrimPrefix(result.URL, p.origin+"/r/")
	if !tokenPattern.MatchString(token) {
		t.Fatal("invalid link")
	}
	page := request(h, "GET", "/r/"+token, "")
	_, link, ok := strings.Cut(page.Body.String(), "ridewing://import?url=")
	encoded, _, _ := strings.Cut(link, "\"")
	decoded, err := url.QueryUnescape(encoded)
	if !ok || err != nil || decoded != result.URL {
		t.Fatal(page.Body.String())
	}
	for range 2 {
		got := request(h, "GET", "/api/routes/"+token, "")
		if got.Code != 200 || got.Body.String() != payload || got.Header().Get("Cache-Control") != "no-store" {
			t.Fatal(got)
		}
	}
	now = result.ExpiresAt
	for _, prefix := range []string{"/r/", "/api/routes/"} {
		if request(h, "GET", prefix+token, "").Code != 404 {
			t.Fatal("expired route accessible")
		}
	}
	p.purge()
	var count int
	if err := p.db.QueryRow("SELECT count(*) FROM routes").Scan(&count); err != nil || count != 0 {
		t.Fatal("expired row retained")
	}
}

func TestInvalidTransfers(t *testing.T) {
	h := fixture(t).handler()
	for _, data := range []string{"{}", strings.Replace(payload, "35.2", "null", 1), strings.Replace(payload, "31.8", "91", 1), strings.Replace(payload, "Hill loop", "  ", 1), strings.Replace(payload, "LineString", "Point", 1)} {
		if request(h, "POST", "/api/routes", data).Code != 400 {
			t.Fatal(data)
		}
	}
	if request(h, "POST", "/api/routes", strings.Repeat(" ", maxBytes+1)).Code != 413 {
		t.Fatal("accepted oversized route")
	}
	if request(h, "GET", "/api/routes/"+strings.Repeat("x", 43), "").Code != 404 {
		t.Fatal("unknown token")
	}
	r := httptest.NewRequest("POST", "/api/routes", strings.NewReader(payload))
	r.Header.Set("Origin", "https://unrelated.example")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("unexpected origin allowed")
	}
}

func TestUpstream(t *testing.T) {
	p := fixture(t)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RawQuery != "" || r.Header.Get("Cookie") != "" {
			t.Error("forwarded private fields")
		}
		if r.URL.Path == "/info" {
			http.Redirect(w, r, "/admin", 302)
			return
		}
		body, _ := io.ReadAll(r.Body)
		if string(body) != "{}" || r.URL.Path != "/route" {
			t.Error("unexpected upstream request")
		}
		w.Write([]byte(payload))
	}))
	defer upstream.Close()
	p.upstream = upstream.URL
	h := p.handler()
	if request(h, "GET", "/info", "").Code != 502 {
		t.Fatal("followed redirect")
	}
	if request(h, "POST", "/route?test=1", "{}").Body.String() != payload {
		t.Fatal("route failed")
	}
}

func TestMaps(t *testing.T) {
	p := fixture(t)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RawQuery != "" || r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" {
			t.Error("forwarded private data")
		}
		switch r.URL.Path {
		case "/maps/":
			w.Write([]byte("<html><head></head><body>Maps</body></html>"))
		case "/maps/assets/app.js":
			w.Header().Set("Content-Type", "application/javascript")
			w.Write([]byte("app"))
		case "/maps/index.html":
			w.Write([]byte("incompatible"))
		default:
			t.Error("unexpected upstream request")
		}
	}))
	defer upstream.Close()
	p.upstream = upstream.URL
	h := p.handler()
	q := "?point=1%2C2&point=3%2C4"
	if request(h, "GET", "/"+q, "").Header().Get("Location") != "/maps/"+q {
		t.Fatal("lost waypoints")
	}
	res := request(h, "GET", "/maps/"+q, "")
	if !strings.Contains(res.Body.String(), "Maps") {
		t.Fatal(res)
	}
	for _, asset := range []string{"/ridewing.js", "/ridewing.css"} {
		if strings.Count(res.Body.String(), asset) != 1 || request(h, "GET", asset, "").Code != 200 {
			t.Fatal(asset)
		}
	}
	if request(h, "GET", "/maps/assets/app.js", "").Body.String() != "app" || request(h, "GET", "/maps/index.html", "").Code != 502 || request(h, "GET", "/maps/%2e%2e/admin", "").Code != 404 {
		t.Fatal("unexpected Maps proxy behavior")
	}
}

func TestRoutingBurst(t *testing.T) {
	p := fixture(t)
	ready := make(chan int, 4)
	release := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ready <- 200
		<-release
	}))
	defer upstream.Close()
	defer close(release)
	p.upstream = upstream.URL
	h := p.handler()
	for range 4 {
		go func() {
			if result := request(h, "POST", "/route", "{}"); result.Code != 200 {
				ready <- result.Code
			}
		}()
	}
	for range 4 {
		select {
		case code := <-ready:
			if code != 200 {
				t.Fatal(code)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("routing stalled")
		}
	}
	if request(h, "POST", "/api/routes", payload).Code != 201 {
		t.Fatal("routing blocked transfer")
	}
}
