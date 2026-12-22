---
description: Fetch web pages behind Cloudflare or bot protection using a real browser backend. Use as a fallback when WebFetch fails with Cloudflare challenge pages, access denied, bot detection, or returns garbled/empty content from a protected site.
user-invocable: false
allowed-tools: Bash(arcesse *)
---

arcesse is a CLI tool backed by a dockerized Camoufox browser that can bypass
Cloudflare and other bot protection. It is installed globally on this system.

## Commands

- `arcesse read <url>` — returns human-readable markdown (like WebFetch). **Use this by default.**
- `arcesse fetch <url>` — returns raw HTML. Use only when you need the actual markup. Auto-detects file downloads and saves them (use `-o <path>` to choose the output path).
- `arcesse cookies <url>` — solves the challenge and prints cookies in Netscape format. Use `-f json` for JSON.

Both write content to stdout and status/errors to stderr.

## Exporting cookies as proxy

Use `arcesse cookies` to solve the challenge once, then reuse the cookies across multiple requests.
Use a domain-derived filename to avoid collisions:

```bash
jar=/tmp/arcesse-example.com.txt
arcesse cookies "https://example.com" > "$jar"
ua=$(sed -n 's/^# User-Agent: //p' "$jar")
curl -b "$jar" -A "$ua" "https://example.com/api/page/1"
curl -b "$jar" -A "$ua" "https://example.com/api/page/2"
```

Always pass the User-Agent from the jar. Cloudflare rejects the cookies with any
other User-Agent, and it can change with every `arcesse cookies` run. With
`-f json`, read it from the `arcesse: User-Agent:` line on stderr.

A missing `cf_clearance` cookie is not an error by itself. Some sites have no
challenge, and some accept the other cookies. Try curl with the jar and the
User-Agent first. If curl still gets a 403, use `arcesse read` or `arcesse fetch`
for each page.

Cookies typically expire after ~30 minutes. If requests start failing again, re-run `arcesse cookies`.
Clean up with `rm` when done, or use a project-local path if you prefer keeping cookies elsewhere.

## Usage

```bash
# Typical usage — pipe through head if you only need a summary
arcesse read "https://example.com/protected-page"

# Raw HTML when needed
arcesse fetch "https://example.com/protected-page"
```

## When to use

1. WebFetch returned a Cloudflare challenge page, "Just a moment...", or access denied
2. WebFetch returned empty or garbled content from a site that should have content
3. The user explicitly asks to fetch a Cloudflare-protected or bot-protected URL

## Requirements

The backend must be running (`docker compose up -d` in the arcesse project).
If arcesse fails with a connection error, tell the user the backend isn't running.
