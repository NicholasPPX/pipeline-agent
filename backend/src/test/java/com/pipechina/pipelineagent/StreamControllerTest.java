package com.pipechina.pipelineagent;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.client.ResponseErrorHandler;
import org.springframework.web.client.RestTemplate;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class StreamControllerTest {

    private static final AtomicReference<String> lastPath = new AtomicReference<>();
    private static final AtomicReference<byte[]> lastBody = new AtomicReference<>();
    private static final AtomicReference<String> lastApiKey = new AtomicReference<>();
    private static final AtomicReference<String> upstreamMode = new AtomicReference<>("sse");
    private static final AtomicReference<CountDownLatch> gate = new AtomicReference<>(new CountDownLatch(1));

    private static final String CHAT_SSE =
            "event: step\n"
            + "data: {\"index\":0,\"status\":\"running\",\"elapsedMs\":0}\n\n"
            + "event: step\n"
            + "data: {\"index\":0,\"status\":\"done\",\"elapsedMs\":12,\"payload\":{\"category\":\"内腐蚀速率预测\",\"confidence\":0.95}}\n\n"
            + "event: done\n"
            + "data: {\"status\":\"needs_params\",\"session\":{\"agentId\":\"internal_corrosion\"},\"actions\":[\"fill\",\"focus\"]}\n\n";

    private static final String RECALC_SSE =
            "event: step\n"
            + "data: {\"index\":0,\"status\":\"done\",\"elapsedMs\":2,\"payload\":{\"first\":false,\"changedCount\":1,\"total\":19}}\n\n"
            + "event: done\n"
            + "data: {\"status\":\"complete\",\"session\":{},\"changes\":[{\"key\":\"co2_pp\",\"from\":0.5,\"to\":0.8}]}\n\n";

    private static final HttpServer upstream;

    static {
        try {
            upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            upstream.createContext("/", exchange -> {
                lastPath.set(exchange.getRequestURI().getPath());
                lastApiKey.set(exchange.getRequestHeaders().getFirst("X-API-Key"));
                try (InputStream in = exchange.getRequestBody()) {
                    lastBody.set(in.readAllBytes());
                }
                String mode = upstreamMode.get();
                if ("error".equals(mode)) {
                    byte[] err = "{\"code\":\"UPSTREAM_FAIL\"}".getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().set("Content-Type", "application/json");
                    exchange.sendResponseHeaders(500, err.length);
                    try (OutputStream out = exchange.getResponseBody()) {
                        out.write(err);
                    }
                    return;
                }
                String path = exchange.getRequestURI().getPath();
                String payload;
                if ("gated".equals(mode)) {
                    payload = "event: step\ndata: {\"index\":0,\"status\":\"running\",\"elapsedMs\":0}\n\n";
                    byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
                    exchange.sendResponseHeaders(200, 0);
                    try (OutputStream out = exchange.getResponseBody()) {
                        out.write(bytes);
                        out.flush();
                        try {
                            gate.get().await(10, TimeUnit.SECONDS);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                        }
                        out.write("event: done\ndata: {\"status\":\"complete\",\"session\":{}}\n\n"
                                .getBytes(StandardCharsets.UTF_8));
                        out.flush();
                    }
                    return;
                }
                payload = path.endsWith("/recalculate/stream") ? RECALC_SSE : CHAT_SSE;
                byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
                exchange.sendResponseHeaders(200, 0);
                try (OutputStream out = exchange.getResponseBody()) {
                    out.write(bytes);
                    out.flush();
                }
            });
            upstream.start();
        } catch (IOException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("app.model.base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
        registry.add("app.model.api-key", () -> "test-model-key");
    }

    @LocalServerPort
    private int port;

    @Autowired
    private ObjectMapper objectMapper;

    private final RestTemplate rest = createRestTemplate();

    private static RestTemplate createRestTemplate() {
        RestTemplate template = new RestTemplate();
        template.setErrorHandler(new ResponseErrorHandler() {
            @Override
            public boolean hasError(org.springframework.http.client.ClientHttpResponse response) {
                return false;
            }

            @Override
            public void handleError(org.springframework.http.client.ClientHttpResponse response) {
                // 测试中直接断言状态码与响应体
            }
        });
        return template;
    }

    @BeforeEach
    void reset() {
        upstreamMode.set("sse");
        gate.set(new CountDownLatch(1));
    }

    private String login() throws Exception {
        String url = "http://localhost:" + port;
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        try {
            rest.exchange(url + "/api/v1/auth/register", HttpMethod.POST,
                    new HttpEntity<>("{\"username\":\"stream01\",\"password\":\"Passw0rd\"}", headers),
                    String.class);
        } catch (Exception ignored) {
            // 已注册时直接进入登录
        }
        ResponseEntity<String> res = rest.exchange(url + "/api/v1/auth/login", HttpMethod.POST,
                new HttpEntity<>("{\"username\":\"stream01\",\"password\":\"Passw0rd\"}", headers), String.class);
        JsonNode json = objectMapper.readTree(res.getBody());
        return json.get("token").asText();
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(token);
        return headers;
    }

    private HttpHeaders jsonHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    @Test
    void requiresJwt() throws Exception {
        byte[] bodyBytes = "{\"message\":\"hi\",\"session\":{}}".getBytes(StandardCharsets.UTF_8);
        String request = "POST /api/v1/chat/stream HTTP/1.1\r\n"
                + "Host: localhost\r\n"
                + "Content-Type: application/json\r\n"
                + "Content-Length: " + bodyBytes.length + "\r\n"
                + "Connection: close\r\n\r\n";
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(5000);
            OutputStream out = socket.getOutputStream();
            out.write(request.getBytes(StandardCharsets.UTF_8));
            out.write(bodyBytes);
            out.flush();
            ByteArrayOutputStream received = new ByteArrayOutputStream();
            socket.getInputStream().transferTo(received);
            String raw = received.toString(StandardCharsets.UTF_8);
            assertThat(raw).startsWith("HTTP/1.1 401");
            assertThat(raw).contains("UNAUTHORIZED");
        }
    }

    @Test
    void chatStreamIsPassedThroughByteExact() throws Exception {
        String token = login();
        String body = "{\"message\":\"温度65℃的内腐蚀速率\",\"session\":{\"id\":\"s1abc\"}}";
        ResponseEntity<byte[]> res = rest.exchange("http://localhost:" + port + "/api/v1/chat/stream",
                HttpMethod.POST, new HttpEntity<>(body.getBytes(StandardCharsets.UTF_8), authHeaders(token)),
                byte[].class);

        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getHeaders().getContentType().toString()).startsWith("text/event-stream");
        assertThat(res.getHeaders().getFirst("Cache-Control")).contains("no-cache");
        assertThat(res.getHeaders().getFirst("X-Accel-Buffering")).isEqualTo("no");
        assertThat(new String(res.getBody(), StandardCharsets.UTF_8)).isEqualTo(CHAT_SSE);
        assertThat(lastPath.get()).isEqualTo("/api/v1/chat/stream");
        assertThat(new String(lastBody.get(), StandardCharsets.UTF_8)).isEqualTo(body);
        assertThat(lastApiKey.get()).isEqualTo("test-model-key");
    }

    @Test
    void recalculateStreamPassesLegalEnum() throws Exception {
        String token = login();
        String body = "{\"session\":{\"id\":\"s1abc\",\"agentId\":\"weld_fracture\","
                + "\"values\":{\"weld_joint\":{\"value\":\"seamless\",\"source\":\"user\"}}}}";
        ResponseEntity<byte[]> res = rest.exchange("http://localhost:" + port + "/api/v1/recalculate/stream",
                HttpMethod.POST, new HttpEntity<>(body.getBytes(StandardCharsets.UTF_8), authHeaders(token)),
                byte[].class);

        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(new String(res.getBody(), StandardCharsets.UTF_8)).isEqualTo(RECALC_SSE);
        assertThat(lastPath.get()).isEqualTo("/api/v1/recalculate/stream");
        assertThat(new String(lastBody.get(), StandardCharsets.UTF_8)).isEqualTo(body);
    }

    @Test
    void invalidRequestReturns400() throws Exception {
        String token = login();
        ResponseEntity<String> chat = rest.exchange("http://localhost:" + port + "/api/v1/chat/stream",
                HttpMethod.POST, new HttpEntity<>("{\"session\":{}}", authHeaders(token)), String.class);
        assertThat(chat.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(chat.getBody()).contains("VALIDATION_ERROR").contains("message");

        ResponseEntity<String> recalc = rest.exchange("http://localhost:" + port + "/api/v1/recalculate/stream",
                HttpMethod.POST,
                new HttpEntity<>("{\"session\":{\"values\":{\"ph\":{\"value\":6,\"source\":\"bogus\"}}}}",
                        authHeaders(token)),
                String.class);
        assertThat(recalc.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(recalc.getBody()).contains("session.agentId").contains("source");
    }

    @Test
    void upstreamErrorReturns502() throws Exception {
        String token = login();
        upstreamMode.set("error");
        ResponseEntity<String> res = rest.exchange("http://localhost:" + port + "/api/v1/chat/stream",
                HttpMethod.POST, new HttpEntity<>("{\"message\":\"hi\",\"session\":{}}", authHeaders(token)),
                String.class);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat(res.getBody()).contains("UPSTREAM_ERROR");
    }

    @Test
    void eventsAreFlushedBeforeUpstreamFinishes() throws Exception {
        String token = login();
        upstreamMode.set("gated");
        CountDownLatch currentGate = gate.get();

        byte[] bodyBytes = "{\"message\":\"hi\",\"session\":{}}".getBytes(StandardCharsets.UTF_8);
        String request = "POST /api/v1/chat/stream HTTP/1.1\r\n"
                + "Host: localhost\r\n"
                + "Authorization: Bearer " + token + "\r\n"
                + "Content-Type: application/json\r\n"
                + "Content-Length: " + bodyBytes.length + "\r\n"
                + "Connection: close\r\n\r\n";

        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(5000);
            OutputStream out = socket.getOutputStream();
            out.write(request.getBytes(StandardCharsets.UTF_8));
            out.write(bodyBytes);
            out.flush();

            InputStream in = socket.getInputStream();
            ByteArrayOutputStream received = new ByteArrayOutputStream();
            byte[] buffer = new byte[1024];
            long deadline = System.currentTimeMillis() + 4000;
            while (!received.toString(StandardCharsets.UTF_8).contains("event: step")
                    && System.currentTimeMillis() < deadline) {
                int read = in.read(buffer);
                if (read == -1) {
                    break;
                }
                received.write(buffer, 0, read);
            }
            // 上游仍在 gate 上等待，但首条 step 事件已到达客户端 => 未被攒块缓冲
            assertThat(received.toString(StandardCharsets.UTF_8)).contains("event: step");
            assertThat(currentGate.getCount()).isEqualTo(1);

            currentGate.countDown();
            while (true) {
                int read = in.read(buffer);
                if (read == -1) {
                    break;
                }
                received.write(buffer, 0, read);
            }
            assertThat(received.toString(StandardCharsets.UTF_8)).contains("event: done");
        }
    }
}
