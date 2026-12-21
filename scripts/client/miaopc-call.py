#!/usr/bin/env python3
"""VPS-side caller for MiaoPCAgent: reads token from
~/.config/miaopcagent/token (never printed), calls the reverse-tunnel
endpoint 127.0.0.1:18766 with Bearer auth.
Usage: miaopc-call.py <path-with-query> [base64-json-body] [timeout-sec]
Prints response body; exit code mirrors HTTP status class (0 for 2xx)."""
import base64, os, sys, urllib.request, urllib.error

def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "/health"
    body_b64 = sys.argv[2] if len(sys.argv) > 2 else ""
    timeout = int(sys.argv[3]) if len(sys.argv) > 3 else 120
    token = open(os.path.expanduser("~/.config/miaopcagent/token")).read().strip()
    data = base64.b64decode(body_b64) if body_b64 else None
    req = urllib.request.Request(
        "http://127.0.0.1:18766" + path, data=data,
        headers={"Authorization": "Bearer " + token,
                 "Content-Type": "application/json"},
        method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            sys.stdout.write(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        sys.stdout.write(e.read().decode("utf-8", "replace"))
        sys.exit(1)

if __name__ == "__main__":
    main()
