package com.pipechina.pipelineagent.api;

import com.pipechina.pipelineagent.service.ModelGatewayService;
import com.pipechina.pipelineagent.service.StreamRequestValidator;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 应用端对前端暴露的两条 SSE 接口。
 * 均受 Bearer JWT 保护；仅做结构校验后把原始请求字节转发给模型侧，并逐事件透传 step/done。
 */
@RestController
@RequestMapping("/api/v1")
public class StreamController {

    private static final String CHAT_PATH = "/api/v1/chat/stream";
    private static final String RECALCULATE_PATH = "/api/v1/recalculate/stream";

    private final StreamRequestValidator validator;
    private final ModelGatewayService gateway;

    public StreamController(StreamRequestValidator validator, ModelGatewayService gateway) {
        this.validator = validator;
        this.gateway = gateway;
    }

    @PostMapping("/chat/stream")
    public void chatStream(@RequestBody byte[] rawBody, HttpServletResponse response) {
        validator.validate(rawBody, true);
        gateway.forward(CHAT_PATH, rawBody, response);
    }

    @PostMapping("/recalculate/stream")
    public void recalculateStream(@RequestBody byte[] rawBody, HttpServletResponse response) {
        validator.validate(rawBody, false);
        gateway.forward(RECALCULATE_PATH, rawBody, response);
    }
}
