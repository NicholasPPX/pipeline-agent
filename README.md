# 管道服役安全智能预测 · 应用端与前端

本仓库包含管网/管道智能体前端原型（已按 `index.html` 引用结构归位）与应用端后端（Java 17 + Spring Boot 3.3）。

架构：`浏览器前端 → 应用端（同源托管前端、JWT 鉴权、SSE 逐事件透传）→ 模型侧（仅应用端环境变量配置）`。前端不接触模型侧地址。

## 目录结构

```
.
├── index.html                 # 主页面（同源）
├── login.html                 # 登录/注册页
├── css/                       # app.css、login.css
├── js/                        # agents.js / nlu.js / models.js（原型展示元数据）
│                              # app.js / config.js / auth.js / sse.js / client.js / login.js（接入改造）
├── assets/                    # pipechina-logo.png
├── 管道智能体接口文档.docx      # 模型侧接口契约
└── backend/                   # 应用端后端（三阶段全部代码）
    ├── pom.xml                # 打包时自动把仓库根目录前端静态文件打进 classpath:/static
    ├── src/main/java/...      # 注册登录/JWT、SSE 网关、配置与异常处理
    ├── src/main/resources/application.yml
    ├── src/test/java/...      # 9 个自动化测试
    ├── scripts/mock_model_server.py  # 本地联调 mock 上游（仅测试用）
    ├── deploy/settings-mirror.xml    # 内网 Maven 镜像配置
    └── .env.example           # 环境变量样例（含 MySQL 切换说明）
```

## 本地启动步骤

要求 JDK 17+、Maven 3.8+、Python 3（仅 mock 上游需要）。

### 1. 启动 mock 上游（本地联调用，模拟模型侧）

```bash
cd backend
MODEL_PORT=38000 MOCK_MODEL_API_KEY=local-model-key python3 scripts/mock_model_server.py
```

### 2. 启动应用端（同源托管前端）

```bash
cd backend
mvn -s deploy/settings-mirror.xml test        # 可直连 Maven Central 时省略 -s
MODEL_BASE_URL=http://localhost:38000 MODEL_API_KEY=local-model-key \
  mvn -s deploy/settings-mirror.xml spring-boot:run
# 或打包运行
mvn -s deploy/settings-mirror.xml package -DskipTests
MODEL_BASE_URL=http://localhost:38000 MODEL_API_KEY=local-model-key \
  java -jar target/pipeline-agent-app-0.1.0.jar
```

### 3. 浏览器访问与登录

- 主页：`http://localhost:38001/`（未登录自动跳转 `/login.html`）
- 登录/注册页：`http://localhost:38001/login.html`
- 登录方式：切到「注册」，填用户名（4–32 位）与密码（8–64 位且含字母+数字），点「注册并登录」；或用注册好的账号直接「登录」。token 保存在浏览器 `localStorage`，之后所有请求自动带 `Authorization: Bearer <token>`；侧栏「退出登录」清除前端 token。

### 4. 走查一遍
1. 点欢迎卡片示例问题，观察 6 步处理步骤逐条流式刷新；mock 上游在步骤 3 返回 `needs_params`，右侧生成参数卡片。
2. 点「用推荐值补全缺失项」，再点右侧「重新计算」，观察 4 步流式刷新并展示 `complete` 结果卡片。

## 模型侧地址隔离
- 前端文件（`index.html`、`login.html`、`css/`、`js/`）中**没有任何模型侧 URL 或端口**；默认同源请求，仅支持通过 `?apiBase=` 或 `localStorage.pipeline_api_base` 覆盖应用端 Base URL。
- 模型侧地址仅通过应用端环境变量 `MODEL_BASE_URL` 配置（默认 `http://localhost:38000`），鉴权由应用端通过 `MODEL_API_KEY` / `MODEL_API_KEY_HEADER` 在转发时附加，前端无感。

## 数据源与生产配置
- 默认 H2 本地文件库 `./data/pipeline_app`（相对 `backend/` 目录），首次启动自动建表 `app_user`。
- 生产切 MySQL 及 JWT 密钥、超时等配置见 `backend/.env.example`；生产务必覆盖 `JWT_SECRET`（≥32 字节）。

## 接口一览
| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/healthz` | 否 | 健康检查 |
| POST | `/api/v1/auth/register` | 否 | 注册 |
| POST | `/api/v1/auth/login` | 否 | 登录，返回 `token/tokenType/expiresIn/user` |
| GET | `/api/v1/auth/me` | 是 | 登录态校验 |
| POST | `/api/v1/chat/stream` | 是 | 6 步提问，POST + SSE 原样透传 `step`/`done` |
| POST | `/api/v1/recalculate/stream` | 是 | 4 步重算，POST + SSE 原样透传 `step`/`done` |
