# pipeline-agent-app（应用端后端）

Java 17 + Spring Boot 3.3 + Maven。完整启动步骤、浏览器登录与走查说明见仓库根目录 `README.md`。

- 工程骨架 + 注册/登录/JWT 鉴权；`POST + SSE` 逐事件原样透传模型侧 `step`/`done`；同源托管仓库根目录的前端静态文件（由 `pom.xml` 资源映射打进 `classpath:/static`，无重复副本）。
- 模型侧地址仅由环境变量 `MODEL_BASE_URL` 配置，鉴权由 `MODEL_API_KEY` / `MODEL_API_KEY_HEADER` 在转发时附加；详见 `.env.example`。
- 默认 H2 文件库 `./data/pipeline_app`；生产切 MySQL 的配置见 `.env.example`。
- `scripts/mock_model_server.py` 仅用于本地联调模拟模型侧，不属于生产代码。

```bash
cd backend
mvn -s deploy/settings-mirror.xml test
MODEL_BASE_URL=http://localhost:38000 MODEL_API_KEY=local-model-key \
  mvn -s deploy/settings-mirror.xml spring-boot:run
```
