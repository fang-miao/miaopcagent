# MiaoPCAgent

让你的 Muse 远程操控你的 Windows 电脑：跑命令、读写文件、
全盘搜索、截图并点击/打字操作桌面应用。

桌面版 Muse 不能敲命令行，这个技能补上 shell 与视觉。

## 架构

```
Muse 云电脑 --SSH--> 你的 VPS --SSH 反向隧道--> 你的 Windows 电脑
```

- 电脑端零依赖 Node agent，只监听本机端口，外界摸不到。
- 隧道走你自己的 VPS，受限用户无 shell，只能转发一个端口。
- Bearer 令牌双重验证，令牌只存在 Muse 云电脑与你的电脑上，VPS 上不存令牌。
- 一键关停、危险命令黑名单、覆盖自动备份、审计日志。

## 快速开始

把本仓库作为技能装给你的 Muse，然后对它说「帮我搭建
MiaoPCAgent」。它会按 `SKILL.md` 的流程问你配置、自动部署、
自测验证。你需要准备：

- 一台有公网 IP 的 VPS（最低配即可）
- Windows 电脑（装 Node.js，或让 Muse 下便携版）

## 目录

- `SKILL.md` — 给 Muse 的搭建与操控手册
- `scripts/pc/` — 电脑端 agent、GUI 脚本、看门狗、一键开关
- `scripts/server/` — VPS 端受限隧道用户搭建脚本
- `scripts/client/` — Muse 端调用工具
- `config.example.json` — 配置模板

## 安全说明

令牌等同你电脑的遥控钥匙：不要外传、不要截图、不要提交到仓库
（`.gitignore` 已排除）。agent 以你本人权限执行命令，请只在
你信任的 Muse 与 VPS 上部署。双击 `kill-switch.bat` 可立即
断开全部通道。

## License

MIT
