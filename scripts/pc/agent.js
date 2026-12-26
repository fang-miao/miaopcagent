// MiaoPCAgent v1.5 - reverse-tunnel PC agent for Muse
// Binds 127.0.0.1 only. Reachable via your VPS SSH reverse tunnel
// (VPS 127.0.0.1:18766 -> this PC 127.0.0.1:8766). No inbound ports.
// v1.1 (2026-12-21): Bearer token auth (token.txt beside this file,
// fail-closed when missing) + STOP file kill switch checked per request.
// v1.2 (2026-12-21): write scope all drives (token file still protected,
// overwrite auto-backup), /search filename search, /open via explorer,
// /servers connectivity check for servers listed in config.json.
// v1.4 (2026-12-21): /gui screenshot+click+type+key+activate via gui.ps1,
// /readb64 chunked binary read (screenshot pullback).
// v1.3 (2026-12-21): /search uses own Everything index instance
// (everything/es.exe -instance MiaoPCAgent), recursive fallback.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { exec, execFile, spawn } = require("child_process");
const net = require("net");

const PORT = 8766;
const ROOT = __dirname;
const LOG = path.join(ROOT, "logs");
const STOP_FILE = path.join(ROOT, "STOP");
fs.mkdirSync(LOG, { recursive: true });

// v1.5 (2026-12-25 hardening): per-route tokens. Any present token file
// is accepted; delete a file + restart to revoke that route alone.
const TOKENS = {};
for (const file of fs.readdirSync(ROOT)) {
  const m = /^token(?:-([\w-]+))?\.txt$/.exec(file);
  if (!m) continue;
  try { const v = fs.readFileSync(path.join(ROOT, file), "utf8").trim(); if (v) TOKENS[m[1] || "legacy"] = v; } catch (e) {}
}
const TOKEN = Object.values(TOKENS)[0] || "";

const BLOCKED = [
  /format\s+[a-z]:/i, /diskpart/i, /bcdedit/i, /cipher\s+\/w/i,
  /rmdir\s+\/s\s+\/q\s+[a-z]:\\?\s*$/i, /del\s+\/[sq].*[a-z]:\\windows/i,
  /reg\s+delete\s+HKLM/i, /shutdown\s+\/[sr]/i, /vssadmin\s+delete/i,
];

function audit(action, detail, ok) {
  const line = JSON.stringify({ t: new Date().toISOString(), action, detail: String(detail).slice(0, 300), ok }) + "\n";
  fs.appendFileSync(path.join(LOG, "audit.jsonl"), line);
}
function send(res, code, obj) {
  const body = Buffer.isBuffer(obj) ? obj : Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { "Content-Type": Buffer.isBuffer(obj) ? "application/octet-stream" : "application/json", "Content-Length": body.length });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}
function writable(p) {
  // v1.2: all drives writable; token files protected
  // separately, overwrite auto-backup, everything audited.
  return /^[A-Za-z]:\\/.test(path.resolve(p));
}
const SKIP_DIRS = new Set(["$recycle.bin", "system volume information", "node_modules", ".git"]);
function searchFiles(root, needle, limit, deadline, out) {
  if (out.length >= limit || Date.now() > deadline) return;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
  for (const e of entries) {
    if (out.length >= limit || Date.now() > deadline) return;
    const full = path.join(root, e.name);
    if (e.name.toLowerCase().includes(needle)) {
      let size = 0, mtime = 0;
      try { const st = fs.statSync(full); size = st.size; mtime = Math.floor(st.mtimeMs); } catch (err) {}
      out.push({ path: full, type: e.isDirectory() ? "dir" : "file", size, mtime });
    }
    if (e.isDirectory() && !SKIP_DIRS.has(e.name.toLowerCase())) {
      searchFiles(full, needle, limit, deadline, out);
    }
  }
}
function tcpCheck(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const sock = net.connect({ host, port });
    const done = (ok) => { sock.destroy(); resolve({ host, port, ok, ms: Date.now() - started }); };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(false));
    sock.once("error", () => done(false));
  });
}
function authorized(req) {
  const h = String(req.headers["authorization"] || "");
  const given = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!given) return false;
  const a = Buffer.from(given);
  return Object.values(TOKENS).some((t) => {
    const b = Buffer.from(t);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}
function isTokenPath(p) {
  const r = path.resolve(p).toLowerCase();
  return path.dirname(r) === ROOT.toLowerCase() &&
    /^token(?:-[\w-]+)?\.txt$/.test(path.basename(r));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  try {
    const stopped = fs.existsSync(STOP_FILE);
    if (url.pathname === "/health") {
      return send(res, stopped ? 503 : 200, { ok: !stopped, stopped, agent: "MiaoPCAgent", version: "1.5.0", auth: TOKEN ? "token" : "missing-token", host: process.env.COMPUTERNAME || "", time: Date.now() });
    }
    if (stopped) { audit("stopped-reject", url.pathname, false); return send(res, 503, { error: "agent stopped by kill switch (STOP file present)" }); }
    if (!authorized(req)) { audit("auth-reject", url.pathname, false); return send(res, 401, { error: "unauthorized" }); }
    if (url.pathname === "/exec" && req.method === "POST") {
      const { cmd, cwd, timeoutSec } = JSON.parse((await readBody(req)).toString() || "{}");
      if (!cmd) return send(res, 400, { error: "cmd required" });
      if (BLOCKED.some((re) => re.test(cmd))) { audit("exec-blocked", cmd, false); return send(res, 403, { error: "blocked by safety list" }); }
      const started = Date.now();
      exec(cmd, { cwd: cwd || ROOT, timeout: Math.min(timeoutSec || 120, 900) * 1000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          audit("exec", cmd, !err);
          send(res, 200, { exit: err ? (err.code ?? 1) : 0, stdout: String(stdout).slice(-200000), stderr: String(stderr).slice(-50000), ms: Date.now() - started });
        });
      return;
    }
    if (url.pathname === "/list") {
      const p = url.searchParams.get("path") || "D:\\";
      const entries = fs.readdirSync(p, { withFileTypes: true }).map((e) => ({
        name: e.name, type: e.isDirectory() ? "dir" : "file",
        size: e.isFile() ? fs.statSync(path.join(p, e.name)).size : 0,
      }));
      audit("list", p, true);
      return send(res, 200, { path: p, entries });
    }
    if (url.pathname === "/read") {
      const p = url.searchParams.get("path");
      if (isTokenPath(p)) {
        audit("read-denied-token", p, false);
        return send(res, 403, { error: "token file is not readable via agent" });
      }
      const data = fs.readFileSync(p);
      audit("read", p, true);
      return send(res, 200, data);
    }
    if (url.pathname === "/write" && req.method === "POST") {
      const p = url.searchParams.get("path");
      if (!writable(p)) { audit("write-denied", p, false); return send(res, 403, { error: "write path must be an absolute drive path" }); }
      if (isTokenPath(p)) {
        audit("write-denied-token", p, false);
        return send(res, 403, { error: "token file is not writable via agent" });
      }
      const data = await readBody(req);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      if (fs.existsSync(p)) fs.copyFileSync(p, p + ".bak-" + new Date().toISOString().slice(0, 10).replace(/-/g, ""));
      fs.writeFileSync(p, data);
      audit("write", p, true);
      return send(res, 200, { ok: true, bytes: data.length });
    }
    if (url.pathname === "/search") {
      const name = (url.searchParams.get("name") || "").toLowerCase();
      if (!name) return send(res, 400, { error: "name required" });
      const roots = (url.searchParams.get("roots") || "C:\\,D:\\,E:\\,F:\\,G:\\,H:\\").split(",").map((r) => r.trim()).filter(Boolean);
      const limit = Math.min(parseInt(url.searchParams.get("limit") || "100", 10) || 100, 500);
      const esExe = path.join(ROOT, "everything", "es.exe");
      const esResult = await new Promise((resolve) => {
        execFile(esExe, ["-instance", "MiaoPCAgent", "-n", String(limit), name],
          { timeout: 20000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
          (err, stdout) => resolve(err ? null : String(stdout)));
      });
      if (esResult !== null) {
        const hits = esResult.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
          .filter((p) => roots.some((r) => p.toUpperCase().startsWith(r.toUpperCase())))
          .map((p) => {
            let type = "file", size = 0, mtime = 0;
            try { const st = fs.statSync(p); type = st.isDirectory() ? "dir" : "file"; size = st.size; mtime = Math.floor(st.mtimeMs); } catch (e) {}
            return { path: p, type, size, mtime };
          });
        audit("search-everything", name, true);
        return send(res, 200, { name, backend: "everything-index", count: hits.length, truncated: hits.length >= limit, hits });
      }
      const deadline = Date.now() + 60000;
      const out = [];
      for (const r of roots) { searchFiles(r, name, limit, deadline, out); if (out.length >= limit) break; }
      audit("search-recursive-fallback", name, true);
      return send(res, 200, { name, backend: "recursive-fallback", count: out.length, truncated: out.length >= limit || Date.now() > deadline, hits: out });
    }
    if (url.pathname === "/gui" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString() || "{}");
      const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "gui.ps1"),
        "-Action", String(body.action || "")];
      if (body.x !== undefined) args.push("-X", String(Math.round(body.x)));
      if (body.y !== undefined) args.push("-Y", String(Math.round(body.y)));
      if (body.text !== undefined) args.push("-Text", String(body.text));
      if (body.keys !== undefined) args.push("-Keys", String(body.keys));
      if (body.width !== undefined) args.push("-Width", String(Math.round(body.width)));
      if (body.rx !== undefined) args.push("-RX", String(Math.round(body.rx)));
      if (body.ry !== undefined) args.push("-RY", String(Math.round(body.ry)));
      if (body.rw !== undefined) args.push("-RW", String(Math.round(body.rw)));
      if (body.rh !== undefined) args.push("-RH", String(Math.round(body.rh)));
      const out = await new Promise((resolve) => {
        execFile("powershell.exe", args, { timeout: 60000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
          (err, stdout, stderr) => resolve({ err: err ? String(err.message) : null, stdout: String(stdout), stderr: String(stderr).slice(-500) }));
      });
      audit("gui", String(body.action || ""), !out.err);
      return send(res, out.err ? 500 : 200, out);
    }
    if (url.pathname === "/readb64") {
      const p = url.searchParams.get("path") || "";
      if (!p || isTokenPath(p)) {
        return send(res, 403, { error: "path not allowed" });
      }
      const offset = Math.max(0, parseInt(url.searchParams.get("offset") || "0", 10) || 0);
      const len = Math.min(12000, Math.max(1, parseInt(url.searchParams.get("len") || "12000", 10) || 12000));
      const data = fs.readFileSync(p);
      return send(res, 200, { total: data.length, offset, b64: data.subarray(offset, offset + len).toString("base64") });
    }
    if (url.pathname === "/open" && req.method === "POST") {
      const { target } = JSON.parse((await readBody(req)).toString() || "{}");
      if (!target || /[\r\n]/.test(target)) return send(res, 400, { error: "target required" });
      const child = spawn("explorer.exe", [target], { detached: true, stdio: "ignore", windowsHide: false });
      child.unref();
      audit("open", target, true);
      return send(res, 200, { ok: true, target });
    }
    if (url.pathname === "/servers") {
      let servers = [];
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
        if (Array.isArray(cfg.servers)) servers = cfg.servers.filter((x) => x && x.host);
      } catch (e) {}
      const results = [];
      for (const s of servers) {
        results.push({ name: s.name, ssh: await tcpCheck(s.host, 22, 5000), https443: await tcpCheck(s.host, 443, 5000) });
      }
      audit("servers", "", true);
      return send(res, 200, { servers: results });
    }
    return send(res, 404, { error: "not found" });
  } catch (e) {
    audit(url.pathname, e.message, false);
    return send(res, 500, { error: e.message });
  }
});
server.listen(PORT, "127.0.0.1", () => console.log("MiaoPCAgent v1.5 listening 127.0.0.1:" + PORT + " auth=" + (TOKEN ? "token" : "MISSING-TOKEN")));
