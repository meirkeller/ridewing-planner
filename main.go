package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"log"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	_ "modernc.org/sqlite"
)

//go:embed web/dist
var assets embed.FS

const maxBytes = 8 << 20

var tokenPattern = regexp.MustCompile("^[A-Za-z0-9_-]{43}$")

type planner struct {
	db       *sql.DB
	origin   string
	upstream string
	ttl      time.Duration
	now      func() time.Time
}

func openDB(dir string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", filepath.Join(dir, "routes.db"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS routes (id BLOB PRIMARY KEY, expires INTEGER NOT NULL, payload BLOB NOT NULL);
 CREATE INDEX IF NOT EXISTS expiry ON routes(expires)`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func (p *planner) purge() {
	if _, err := p.db.Exec("DELETE FROM routes WHERE expires <= ?", p.now().Unix()); err != nil {
		log.Print("route cleanup failed")
	}
}

func validRoute(data []byte) bool {
	var route struct {
		Version int
		Name    string
		Paths   []struct {
			Points struct {
				Type        string
				Coordinates [][]*float64
			}
			Instructions []json.RawMessage
		}
	}
	if !utf8.Valid(data) || json.Unmarshal(data, &route) != nil || route.Version != 1 || len(route.Paths) != 1 || strings.TrimSpace(route.Name) == "" || utf8.RuneCountInString(route.Name) > 120 {
		return false
	}
	points := route.Paths[0].Points
	if points.Type != "LineString" || len(points.Coordinates) < 2 || len(points.Coordinates) > 50000 {
		return false
	}
	for _, c := range points.Coordinates {
		if len(c) < 2 || len(c) > 3 || c[0] == nil || c[1] == nil || *c[0] < -180 || *c[0] > 180 || *c[1] < -90 || *c[1] > 90 || len(c) == 3 && c[2] == nil {
			return false
		}
	}
	return true
}

func (p *planner) create(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "Upload too large or interrupted", 413)
		return
	}
	if !validRoute(data) {
		http.Error(w, "Invalid route", 400)
		return
	}
	key := make([]byte, 32)
	rand.Read(key)
	token := base64.RawURLEncoding.EncodeToString(key)
	id := sha256.Sum256([]byte(token))
	now := p.now()
	expiry := now.Add(p.ttl).UTC().Truncate(time.Second)
	// Bound active storage even when concurrent clients submit routes.
	result, err := p.db.ExecContext(r.Context(), `INSERT INTO routes SELECT ?,?,?
 WHERE (SELECT coalesce(sum(length(payload)),0) FROM routes WHERE expires>?) + ? <= ?
 AND (SELECT count(*) FROM routes WHERE expires>?) < 1000`, id[:], expiry.Unix(), data, now.Unix(), len(data), 128<<20, now.Unix())
	if err != nil {
		http.Error(w, "Storage unavailable", 503)
		return
	}
	if n, _ := result.RowsAffected(); n != 1 {
		http.Error(w, "Try again later", 429)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(201)
	json.NewEncoder(w).Encode(map[string]any{"url": p.origin + "/r/" + token, "expiresAt": expiry})
}

var landing = template.Must(template.New("import").Parse(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RideWing · Import route</title>
<style>body{font:18px system-ui;color:#132622;background:#eff5f2;margin:12vh auto;padding:1rem;max-width:26rem}a{display:inline-block;background:#006b50;color:white;padding:1rem;border-radius:1rem;text-decoration:none}</style>
<main><h1>Import your route</h1><p>Review this route on your iPhone before saving it.</p><a href="ridewing://import?url={{.}}">Open in RideWing</a><p>Or copy this page’s address into the RideWing route scanner.</p></main></html>`))

func (p *planner) read(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	if !tokenPattern.MatchString(token) {
		http.NotFound(w, r)
		return
	}
	id := sha256.Sum256([]byte(token))
	var data []byte
	err := p.db.QueryRowContext(r.Context(), "SELECT payload FROM routes WHERE id=? AND expires>?", id[:], p.now().Unix()).Scan(&data)
	if err == sql.ErrNoRows {
		http.Error(w, "Route unavailable or expired", 404)
		return
	}
	if err != nil {
		http.Error(w, "Storage unavailable", 503)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/r/") {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
		landing.Execute(w, p.origin+"/r/"+token)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(data)
}

var routingClient = &http.Client{Timeout: 35 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

var mapsFile = regexp.MustCompile(`^/maps/([a-zA-Z0-9_-][a-zA-Z0-9._-]*/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*$`)

func (p *planner) proxy(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	maps := strings.HasPrefix(path, "/maps/")
	index := path == "/maps/" || path == "/maps/index.html"
	if maps && !index && !mapsFile.MatchString(path) {
		http.NotFound(w, r)
		return
	}
	// Use only the configured origin and a validated path. Never forward credentials or query strings.
	req, err := http.NewRequestWithContext(r.Context(), r.Method, p.upstream+r.URL.Path, r.Body)
	if err != nil {
		http.Error(w, "Invalid routing request", 400)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := routingClient.Do(req)
	if err != nil {
		http.Error(w, "Routing unavailable", 502)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		http.Error(w, "Unexpected upstream redirect", 502)
		return
	}
	if maps {
		if resp.StatusCode != 200 {
			http.Error(w, "Maps unavailable", resp.StatusCode)
			return
		}
		w.Header().Set("Content-Type", resp.Header.Get("Content-Type"))
		if index {
			html, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
			marker := []byte("</head>")
			if err != nil || len(html) >= 1<<20 || !bytes.Contains(html, marker) {
				http.Error(w, "Unsupported Maps page", 502)
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(bytes.Replace(html, marker, []byte(`<link rel="stylesheet" href="/ridewing.css"><script defer src="/ridewing.js"></script></head>`), 1))
			return
		}
	} else {
		w.Header().Set("Content-Type", "application/json")
	}
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, resp.Body)
}

func (p *planner) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { fmt.Fprintln(w, "ok") })
	mux.HandleFunc("POST /api/routes", p.create)
	mux.HandleFunc("GET /api/routes/{token}", p.read)
	mux.HandleFunc("GET /r/{token}", p.read)
	mux.HandleFunc("GET /info", p.proxy)
	mux.HandleFunc("POST /route", p.proxy)
	mux.HandleFunc("GET /maps/", p.proxy)
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		target := "/maps/"
		if r.URL.RawQuery != "" {
			target += "?" + r.URL.RawQuery
		}
		http.Redirect(w, r, target, http.StatusTemporaryRedirect)
	})
	for _, name := range []string{"ridewing.js", "ridewing.css"} {
		mux.HandleFunc("GET /"+name, func(w http.ResponseWriter, r *http.Request) { http.ServeFileFS(w, r, assets, "web/dist/"+name) })
	}
	uploads := make(chan struct{}, 2)
	routing := make(chan struct{}, 8)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == "POST" {
			if origin := r.Header.Get("Origin"); origin != "" && origin != p.origin {
				http.Error(w, "Origin rejected", 403)
				return
			}
			if t, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); t != "application/json" {
				http.Error(w, "Expected JSON", 415)
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
			slots := uploads
			if r.URL.Path == "/route" {
				slots = routing
			}
			select {
			case slots <- struct{}{}:
				defer func() { <-slots }()
			default:
				http.Error(w, "Busy", 429)
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func endpoint(key string, secure bool) string {
	u, err := url.Parse(os.Getenv(key))
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Scheme != "https" && (secure || u.Scheme != "http") || u.Path != "" && u.Path != "/" {
		log.Fatalf("invalid %s origin", key)
	}
	return u.Scheme + "://" + u.Host
}

func main() {
	dir := os.Getenv("DATA_DIR")
	if dir == "" {
		dir = "/data"
	}
	ttl := 15 * time.Minute
	if raw := os.Getenv("ROUTE_TTL"); raw != "" {
		var err error
		ttl, err = time.ParseDuration(raw)
		if err != nil || ttl < time.Second || ttl > 24*time.Hour {
			log.Fatal("invalid ROUTE_TTL")
		}
	}
	db, err := openDB(dir)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	p := planner{db, endpoint("PUBLIC_URL", true), endpoint("GRAPHHOPPER_URL", false), ttl, time.Now}
	p.purge()
	go func() {
		for range time.Tick(time.Minute) {
			p.purge()
		}
	}()
	server := http.Server{Addr: ":8080", Handler: p.handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(server.ListenAndServe())
}
