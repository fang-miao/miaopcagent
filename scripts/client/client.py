#!/usr/bin/env python3
"""MiaoPCAgent client: Muse -> SSH to your VPS -> reverse tunnel -> PC agent.

The Bearer token lives only on the VPS (~/.config/miaopcagent/token) and on
the PC; it never passes through this client or the chat.

Environment:
  MIAOPC_SERVER   e.g. ubuntu@203.0.113.10   (your VPS login)
  MIAOPC_SSH_KEY  path to SSH key for the VPS (default ~/.ssh/id_ed25519)
  MIAOPC_PC_DIR   agent folder on the PC, e.g. D:\\MiaoPCAgent

Usage:
  client.py health
  client.py exec '<cmd>' [timeout]
  client.py list '<path>'
  client.py search '<name>' [roots]
  client.py open '<target>'
  client.py servers
  client.py gui '<json>'     e.g. {"action":"batch","text":"[...]"}
  client.py shot <out.jpg> [rx,ry,rw,rh]
"""
import base64, json, os, subprocess, sys, urllib.parse

SERVER = os.environ.get("MIAOPC_SERVER", "ubuntu@YOUR_VPS_IP")
SSH_KEY = os.path.expanduser(os.environ.get("MIAOPC_SSH_KEY", "~/.ssh/id_ed25519"))
PC_DIR = os.environ.get("MIAOPC_PC_DIR", r"D:\MiaoPCAgent")


def call(path, payload=None, timeout=120):
    body = base64.b64encode(json.dumps(payload).encode()).decode() if payload is not None else ""
    out = subprocess.run(
        ["ssh", "-i", SSH_KEY, "-o", "StrictHostKeyChecking=accept-new",
         "-o", "ConnectTimeout=10", SERVER,
         f"python3 ~/.local/bin/miaopc-call.py '{path}' '{body}' {timeout}"],
        capture_output=True, text=True, timeout=timeout + 30)
    return out.stdout


def main():
    cmd = sys.argv[1]
    if cmd == "health":
        print(call("/health", None, 15))
    elif cmd == "exec":
        timeout = int(sys.argv[3]) if len(sys.argv) > 3 else 120
        print(call("/exec", {"cmd": sys.argv[2], "timeoutSec": timeout}, timeout))
    elif cmd == "list":
        print(call("/list?path=" + urllib.parse.quote(sys.argv[2]), None, 60))
    elif cmd == "search":
        q = "/search?name=" + urllib.parse.quote(sys.argv[2])
        if len(sys.argv) > 3:
            q += "&roots=" + urllib.parse.quote(sys.argv[3])
        print(call(q, None, 90))
    elif cmd == "open":
        print(call("/open", {"target": sys.argv[2]}, 30))
    elif cmd == "servers":
        print(call("/servers", None, 30))
    elif cmd == "gui":
        print(call("/gui", json.loads(sys.argv[2]), 90))
    elif cmd == "shot":
        payload = {"action": "shot", "width": 1280}
        if len(sys.argv) > 3:
            rx, ry, rw, rh = (int(v) for v in sys.argv[3].split(","))
            payload.update({"rx": rx, "ry": ry, "rw": rw, "rh": rh, "width": rw // 2})
        meta = json.loads(json.loads(call("/gui", payload, 90))["stdout"])
        shot_pc = PC_DIR + r"\shot.jpg"
        r = subprocess.run(
            ["ssh", "-i", SSH_KEY, "-o", "StrictHostKeyChecking=accept-new",
             "-o", "ConnectTimeout=10", SERVER,
             "TOKEN=$(cat ~/.config/miaopcagent/token); curl -s -m 60 "
             "-H \"Authorization: Bearer $TOKEN\" "
             f"\"http://127.0.0.1:18766/read?path={urllib.parse.quote(shot_pc)}\""],
            capture_output=True, timeout=90)
        out_path = sys.argv[2]
        open(out_path, "wb").write(r.stdout)
        print(json.dumps({**meta, "saved": out_path, "pulled": len(r.stdout)}))
    else:
        print(__doc__)
        sys.exit(1)


if __name__ == "__main__":
    main()
