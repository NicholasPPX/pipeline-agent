package com.pipechina.pipelineagent.service;

import com.pipechina.pipelineagent.config.AppProperties;
import com.pipechina.pipelineagent.util.SseFrameCopier;
import jakarta.servlet.http.HttpServletResponse;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

/**
 * 应用端 → 模型侧的内部网关。
 * 请求体原字节转发；响应按 SSE 事件边界逐事件原样透传，不解析/改写 step/done 字段。
 * 直接写 HttpServletResponse 输出流，避免异步分发引入的缓冲或帧截断。
 */
@Service
public class ModelGatewayService {

    private static final Logger log = LoggerFactory.getLogger(ModelGatewayService.class);
    private static final int ERROR_BODY_LIMIT = 4096;

    private final AppProperties.Model properties;

    public ModelGatewayService(AppProperties properties) {
        this.properties = properties.getModel();
    }

    public void forward(String upstreamPath, byte[] rawBody, HttpServletResponse response) {
        String baseUrl = properties.getBaseUrl();
        if (baseUrl == null || baseUrl.isBlank()) {
            throw new IllegalStateException("MODEL_BASE_URL 未配置");
        }
        String url = baseUrl.replaceAll("/+$", "") + upstreamPath;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setConnectTimeout(properties.getConnectTimeoutMs());
            conn.setReadTimeout(properties.getReadTimeoutMs());
            conn.setRequestProperty("Content-Type", MediaType.APPLICATION_JSON_VALUE);
            conn.setRequestProperty("Accept", MediaType.TEXT_EVENT_STREAM_VALUE);
            if (properties.getApiKey() != null && !properties.getApiKey().isBlank()) {
                conn.setRequestProperty(
                        properties.getApiKeyHeader() == null || properties.getApiKeyHeader().isBlank()
                                ? "X-API-Key" : properties.getApiKeyHeader(),
                        properties.getApiKey());
            }
            conn.setFixedLengthStreamingMode(rawBody.length);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(rawBody);
                out.flush();
            }

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                String errorBody = readBounded(conn.getErrorStream());
                log.warn("模型侧返回非 2xx，url={}, status={}, body={}", url, status, errorBody);
                throw new UpstreamException(HttpStatus.BAD_GATEWAY, "UPSTREAM_ERROR",
                        "模型侧返回异常状态: " + status);
            }

            response.setStatus(HttpStatus.OK.value());
            response.setHeader(HttpHeaders.CONTENT_TYPE, "text/event-stream;charset=UTF-8");
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-cache, no-transform");
            response.setHeader("X-Accel-Buffering", "no");

            try (InputStream in = conn.getInputStream(); OutputStream out = response.getOutputStream()) {
                SseFrameCopier copier = new SseFrameCopier(out);
                byte[] buffer = new byte[4096];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    copier.accept(buffer, read);
                }
                copier.finish();
                out.flush();
            } catch (IOException e) {
                log.warn("模型侧 SSE 流中断，url={}, message={}", url, e.getMessage());
            }
        } catch (SocketTimeoutException e) {
            log.warn("连接或读取模型侧超时，url={}", url, e);
            throw new UpstreamException(HttpStatus.GATEWAY_TIMEOUT, "UPSTREAM_TIMEOUT", "模型侧响应超时");
        } catch (IOException e) {
            log.warn("无法连接模型侧，url={}", url, e);
            throw new UpstreamException(HttpStatus.BAD_GATEWAY, "UPSTREAM_UNAVAILABLE", "模型侧不可用");
        } finally {
            disconnect(conn);
        }
    }

    private void disconnect(HttpURLConnection conn) {
        if (conn != null) {
            conn.disconnect();
        }
    }

    private String readBounded(InputStream in) throws IOException {
        if (in == null) {
            return "";
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[1024];
        int read;
        try (InputStream stream = in) {
            while (out.size() < ERROR_BODY_LIMIT && (read = stream.read(buffer)) != -1) {
                out.write(buffer, 0, Math.min(read, ERROR_BODY_LIMIT - out.size()));
            }
        }
        return out.toString(StandardCharsets.UTF_8);
    }
}
