# 拆弹猫（Exploding Kittens）· 网页版好友约局

网页 H5 版拆弹猫，支持 2–6 人好友约局联机对战。卡牌规则采用**微信小程序版**的本地化卡表（甩锅×1/×2、预言、转向、抽底、交换、索要、透视、洗牌、跳过、拆除、炸弹）。

## 1 本地运行

```bash
npm install
npm start
```

浏览器打开 http://localhost:3000 。开两个浏览器窗口（或同一 WiFi 下用手机访问电脑的局域网 IP），一个创建房间、复制房间码，另一个输码加入，房主点「开始游戏」即可对战。

## 2 部署到公网（微信发链接远程开黑）

### 2.1 Render（推荐）

1. 把本项目推到一个 GitHub 仓库。
2. 打开 [render.com](https://render.com)，用 GitHub 登录，`New +` → `Blueprint`，选择该仓库。
3. 仓库根目录已带 `render.yaml`，会自动创建一个 web 服务（含 `/health` 健康检查），点 `Apply` 部署。
4. 部署完成后得到地址 `https://<你的应用>.onrender.com`，把「链接 + 房间码」发到微信，好友点开即可加入。

### 2.2 Railway

1. 推到 GitHub 后，在 [railway.app](https://railway.app) 新建项目 → `Deploy from GitHub repo` 选择本仓库。
2. 启动命令保持 `node server.js`（或直接识别 `package.json` 的 `start`），`PORT` 由平台自动注入，无需手动设置。
3. 得到公网地址后同上分享。

> 提示：免费档通常有「空闲自动休眠」——约 15 分钟无人连接会休眠，第一个加入的好友会触发冷启动，等十几秒即可进房，之后正常。

## 3 玩法速览

- 目标：活到最后。抽到「炸弹」且没有「拆除」就出局。
- 你的回合：可连续打出任意张牌（透视/预言/洗牌/转向/交换/索要/抽底 打出即生效），最后「摸牌」结束回合。
- 「跳过」：不摸牌直接结束回合。「甩锅×1/×2」：不摸牌，指定一人替你摸 1/2 张（可叠加）。「转向」反转出牌方向。
- 「拆除」不能主动打出，只在抽到炸弹时自动使用，然后把炸弹秘密放回牌堆任意位置。
- 牌堆抽空仍未分胜负则平局。

## 4 项目结构

```
server.js      Node 入口：HTTP 静态托管 + WebSocket 房间管理
game.js        卡牌定义、组牌、对局状态机与权威规则
public/        前端（index.html / style.css / app.js）
Dockerfile     Docker 部署镜像
render.yaml    Render 一键部署配置
```
