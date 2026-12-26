#!/usr/bin/env python3
"""MiaoPCAgent client: call the PC agent through your VPS relay(s).

Claude VM -> SSH to relay with local port forward to the relay's
127.0.0.1:18766 (PC reverse tunnel) -> PC agent. Routes are read from
~/.config/miaopcagent/routes.json:
  [{"name": "main", "host": "YOUR_VPS_IP", "user": "ubuntu"}]
The Bearer credential lives only on this VM (~/.config/miaopcagent/token-<route>,
fallback token-legacy) and on the PC; relays store no credential and only
forward encrypted SSH traffic.
Usage: pc2.py health | exec '<cmd>' [timeout] | list '<path>' |
       search '<name>' [roots] | open '<target>' | servers |
       gui '<json>' | shot <out.jpg> [rx,ry,rw,rh] | route-health <route>
"""
import json, os, socket, subprocess, sys, time, urllib.parse, urllib.request, urllib.error

TOKEN_DIR = os.path.expanduser("~/.config/miaopcagent")

def load_routes():
    p = os.path.join(TOKEN_DIR, "routes.json")
    if not os.path.exists(p):
        raise RuntimeError(
            f"missing {p}; create it as "
            '[{"name": "main", "host": "YOUR_VPS_IP", "user": "ubuntu"}]')
    routes = []
    for r in json.load(open(p)):
        routes.append((r["name"], r["host"], r.get("user", "ubuntu")))
    if not routes:
        raise RuntimeError(f"no routes configured in {p}")
    return routes

ROUTES = load_routes()

def token_for(route):
    for name in (f"token-{route}", "token-legacy"):
        p = os.path.join(TOKEN_DIR, name)
        if os.path.exists(p):
            return open(p).read().strip()
    raise RuntimeError(f"no token file for route {route}")

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]; s.close(); return port

def call_via(route, host, path, payload=None, timeout=120, raw=False, user="ubuntu"):
    port = free_port()
    ssh = subprocess.Popen(
        ["ssh", "-i", os.path.expanduser("~/.ssh/id_ed25519"),
         "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new",
         "-o", "ConnectTimeout=10", "-o", "ExitOnForwardFailure=yes",
         "-N", "-L", f"127.0.0.1:{port}:127.0.0.1:18766", f"{user}@{host}"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        deadline = time.time() + 15
        while True:
            if ssh.poll() is not None:
                raise RuntimeError(f"ssh tunnel via {route} exited")
            try:
                socket.create_connection(("127.0.0.1", port), timeout=1).close()
                break
            except OSError:
                if time.time() > deadline:
                    raise RuntimeError(f"ssh tunnel via {route} not ready")
                time.sleep(0.2)
        data = payload if isinstance(payload, bytes) else (
            json.dumps(payload).encode() if payload is not None else None)
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}" + path, data=data,
            headers={"Authorization": "Bearer " + token_for(route),
                     "Content-Type": "application/json"},
            method="POST" if data is not None else "GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read()
        except urllib.error.HTTPError as e:
            body = e.read()
            if not raw:
                return body.decode("utf-8", "replace")
            raise RuntimeError(f"HTTP {e.code}: {body[:200]!r}")
        return body if raw else body.decode("utf-8", "replace")
    finally:
        ssh.terminate()
        try:
            ssh.wait(timeout=5)
        except subprocess.TimeoutExpired:
            ssh.kill()

def call(path, payload=None, timeout=120, raw=False, routes=ROUTES):
    last = None
    for route, host, user in routes:
        try:
            out = call_via(route, host, path, payload, timeout, raw, user)
            if raw or out.strip():
                return out
        except Exception as e:
            last = e
    raise RuntimeError(f"all routes failed: {last}")

def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "health"
    if cmd == "health":
        print(call("/health", timeout=15))
    elif cmd == "route-health":
        route = sys.argv[2]
        print(call("/health", timeout=15,
                   routes=[r for r in ROUTES if r[0] == route]))
    elif cmd == "exec":
        t = int(sys.argv[3]) if len(sys.argv) > 3 else 120
        print(call("/exec", {"cmd": sys.argv[2], "timeoutSec": t}, timeout=t + 30))
    elif cmd == "list":
        print(call("/list?path=" + urllib.parse.quote(sys.argv[2]), timeout=20))
    elif cmd == "search":
        q = "/search?name=" + urllib.parse.quote(sys.argv[2])
        if len(sys.argv) > 3:
            q += "&roots=" + urllib.parse.quote(sys.argv[3])
        print(call(q, timeout=90))
    elif cmd == "gui":
        print(call("/gui", json.loads(sys.argv[2]), 90))
    elif cmd == "shot":
        payload = {"action": "shot", "width": 1280}
        if len(sys.argv) > 3:
            rx, ry, rw, rh = (int(v) for v in sys.argv[3].split(","))
            payload.update({"rx": rx, "ry": ry, "rw": rw, "rh": rh, "width": rw // 2})
        meta = json.loads(json.loads(call("/gui", payload, 90))["stdout"])
        out = sys.argv[2] if len(sys.argv) > 2 else "/tmp/pc-shot.jpg"
        data = call("/read?path=" + urllib.parse.quote(os.environ.get("MIAOPCAGENT_DIR", r"D:\MiaoPCAgent") + r"\shot.jpg"),
                    timeout=60, raw=True)
        if len(data) != meta["bytes"]:
            raise RuntimeError(f"shot size mismatch {len(data)} != {meta['bytes']}")
        open(out, "wb").write(data)
        print(json.dumps({**meta, "saved": out, "pulled": len(data)}))
    elif cmd == "open":
        print(call("/open", {"target": sys.argv[2]}, timeout=20))
    elif cmd == "servers":
        print(call("/servers", timeout=30))
    else:
        print(__doc__)

if __name__ == "__main__":
    main()
