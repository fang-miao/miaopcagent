---
name: miaopcagent
description: 给用户的 Windows 电脑装一个自建远程操控 agent（MiaoPCAgent）：经用户自己的 VPS 做 SSH 反向隧道，Muse 可远程跑命令、读写文件、全盘搜索、截图并点击/打字操控桌面应用。桌面版 Muse 不能敲命令行，这个技能补上 shell 与视觉。用户要求搭建远程操控电脑、或已装好后要求操作其电脑时使用。
---

# MiaoPCAgent 远程操控技能

## 架构

```
Muse 云电脑 --SSH--> 用户的 VPS --SSH 反向隧道--> 用户的 Windows 电脑
              (令牌只存在 Muse 云电脑与用户电脑上，VPS 上不放令牌)
```

- 电脑端：`agent.js` v1.5（Node 零依赖，监听 127.0.0.1:8766）+ `gui.ps1`
  （截图/点击/打字/按键）+ 看门狗 `start.ps1`（开机自启、断线重连）。
  v1.5 起支持每条隧道独立令牌：`token-<线路名>.txt`（如
  `token-main.txt`/`token-backup.txt`），旧 `token.txt` 仍兼容；
  任一线路令牌泄露只吊销该线路。
- VPS 端：受限用户 `pcagent`（无 shell，只能转发 127.0.0.1:18766）。
  **VPS 上不存令牌、不放调用器**——VPS 被攻陷也拿不到电脑控制权。
- Muse 端：`scripts/client/pc2.py`，SSH 本地转发到 VPS 的
  127.0.0.1:18766 再带对应线路令牌调用 agent；令牌存
  `~/.config/miaopcagent/token-<线路名>`（chmod 600）。

能力：命令执行、文件读写（覆盖自动备份）、全盘文件名搜索
（可选 Everything 索引）、打开应用、服务器连通检查、截图 +
视觉定位点击/打字（分层操控见下）。

## 搭建流程（Muse 按序执行，关键节点停下来等用户）

### 0. 先问清配置
- VPS 公网 IP 与登录用户（没有 VPS 先引导用户开一台最低配即可）。
- 电脑上 agent 的安装目录（建议非 C 盘，如 `D:\MiaoPCAgent`）。
- 电脑是否已装 Node.js；没装则下载便携版 Node 放进安装目录
  （下载前经用户批准）。

### 1. 电脑端部署
1. 把 `scripts/pc/` 全部文件放进安装目录。
2. 复制 `config.example.json` 为 `config.json`，填 VPS IP。
3. 生成隧道钥匙：`ssh-keygen -t ed25519 -f <安装目录>\tunnel_key -N ""`。
4. 生成令牌：随机 32 字节 hex，写入安装目录 `token.txt`，
   ACL 只留当前用户。**令牌不进聊天、不进仓库。**
5. 注册开机自启：HKCU Run 键指向 `start.bat`。
6. （可选）全盘索引：引导用户从 voidtools 官网下载 Everything +
   es.exe 放进 `everything\` 子目录，配置 folder 索引全部盘符，
   实例名 `MiaoPCAgent`。不要打包分发 Everything 的 exe。

### 2. VPS 端部署
1. 把电脑端隧道公钥传到 VPS，运行
   `scripts/server/setup-server.sh '<公钥>'` 建受限 pcagent 用户。
2. VPS 上**不放调用器、不存令牌**（v1.5 安全模型）；调用器
   `scripts/client/pc2.py` 只跑在 Muse 云电脑上。
3. 每条隧道一份独立令牌：电脑端 `token-<线路名>.txt` 与 Muse
   云电脑 `~/.config/miaopcagent/token-<线路名>`（chmod 600）配对，
   经安全通道直传，不进聊天、不经 VPS 落盘。
4. Muse 云电脑的 SSH 公钥加入 VPS 登录用户的 authorized_keys。

### 3. 启动与自测（不过关不算完成）
1. 电脑端运行 `start.bat`，等看门狗拉起 agent + 隧道。
2. `client.py health` 返回 ok 且 auth=token。
3. `client.py exec 'whoami'` 返回电脑用户名。
4. `client.py search '<已知文件名>'` 能搜到。
5. `client.py shot out.jpg` 能拉回截图。
6. 无令牌/错令牌请求应返回 401。

### 4. 交代用户的安全事项（必须说清）
- 一键关停：双击 `kill-switch.bat` 立即断开 agent 与隧道；
  `start-agent.bat` 恢复。
- 令牌等同电脑的遥控钥匙，不要外传、不要截图发出去。
- agent 以用户本人权限跑命令，危险命令有黑名单拦截，
  但不要把令牌交给不可信的程序。

## 日常操控（装好后）

入口：`python3 scripts/client/client.py <命令>`，环境变量
`MIAOPC_SERVER=用户@VPS_IP`、`MIAOPC_PC_DIR=<电脑安装目录>`。

界面操控按成本分层，成功即停：
1. 应用接口/命令行/配置文件——不开窗口。
2. 控件树（UIAutomation）——原生应用读控件名+坐标；
   网页套壳类读不到就跳过。
3. 坐标宏——摸清过的应用盲点坐标，只截一张确认；
   窗口位置变了先局部截图重新定位。
4. 局部截图——`shot out.jpg rx,ry,rw,rh` 只截目标区域。
5. 全屏截图兜底。

速度：多步动作合并一次 batch 调用
（`gui {"action":"batch","text":"[{...},{...}]"}`），
不要逐步单独往返；等待应用生成时一次等够，不频繁截图轮询。
每步目标 ≤10 秒。

发送/提交/付款类动作必须是用户明确说过的最后一步。

## 更新记录

- v1.5（2026-12-25，连带风险审计后加固）：每条隧道独立令牌
  （`token-<线路名>.txt`，全部令牌文件受保护不可经 agent 读写）；
  令牌与调用器撤出 VPS，Muse 端改 SSH 本地转发调用（`pc2.py`，
  主/备双线路自动切换）；旧统一令牌已吊销。配套运维：VPS 开
  ufw + fail2ban、关 sshd X11/agent 转发、服务器之间不留互登钥匙。
- v1.4（2026-12-21）：视觉操控 `/gui`、全盘搜索、双隧道。
