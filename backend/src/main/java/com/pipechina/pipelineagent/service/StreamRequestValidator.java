package com.pipechina.pipelineagent.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * 只做请求体结构与类型检查，不修改原始 JSON，也不做业务参数枚举/范围判断。
 * 业务参数完整性、取值范围与枚举校验（如 weld_joint 仅允许
 * seamless / girth / spiral / longitudinal）由模型侧步骤 3/1 完成，
 * 以便原样透传 needs_params 与语义 warnings。
 */
@Component
public class StreamRequestValidator {

    private static final Set<String> VALID_SOURCES = Set.of("llm", "nlu", "user", "default");

    private final ObjectMapper objectMapper;

    public StreamRequestValidator(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public JsonNode validate(byte[] rawBody, boolean chat) {
        if (rawBody == null || rawBody.length == 0) {
            throw new StreamValidationException("BAD_REQUEST", "请求体不能为空");
        }
        JsonNode root;
        try {
            root = objectMapper.readTree(rawBody);
        } catch (IOException e) {
            throw new StreamValidationException("BAD_REQUEST", "请求体不是合法 JSON");
        }
        if (root == null || !root.isObject()) {
            throw new StreamValidationException("BAD_REQUEST", "请求体必须是 JSON 对象");
        }

        Map<String, String> fields = new LinkedHashMap<>();
        if (chat) {
            JsonNode message = root.get("message");
            if (message == null || !message.isTextual() || message.asText().isBlank()) {
                fields.put("message", "message 必须为非空字符串");
            }
        }
        JsonNode session = root.get("session");
        if (session == null || !session.isObject()) {
            fields.put("session", "session 必须为 JSON 对象");
        } else {
            validateSession(session, chat, fields);
        }
        if (!fields.isEmpty()) {
            throw new StreamValidationException("请求参数校验失败", fields);
        }
        return root;
    }

    private void validateSession(JsonNode session, boolean chat, Map<String, String> fields) {
        if (!chat) {
            JsonNode agentId = session.get("agentId");
            if (agentId == null || !agentId.isTextual() || agentId.asText().isBlank()) {
                fields.put("session.agentId", "重新计算时 session.agentId 必填");
            }
            JsonNode values = session.get("values");
            if (values == null || !values.isObject()) {
                fields.put("session.values", "重新计算时 session.values 必须为对象");
            }
        } else {
            JsonNode agentId = session.get("agentId");
            if (agentId != null && !agentId.isNull() && !agentId.isTextual()) {
                fields.put("session.agentId", "session.agentId 必须为字符串或 null");
            }
        }
        JsonNode confidence = session.get("confidence");
        if (confidence != null && !confidence.isNull()) {
            if (!confidence.isNumber() || confidence.asDouble() < 0 || confidence.asDouble() > 1) {
                fields.put("session.confidence", "session.confidence 必须为 0~1 的数字");
            }
        }
        validateParamMap(session.get("values"), "session.values", fields);
        validateParamMap(session.get("computed"), "session.computed", fields);
    }

    private void validateParamMap(JsonNode map, String path, Map<String, String> fields) {
        if (map == null || map.isNull()) {
            return;
        }
        if (!map.isObject()) {
            fields.put(path, path + " 必须为对象或 null");
            return;
        }
        var iterator = map.fields();
        while (iterator.hasNext()) {
            var entry = iterator.next();
            String itemPath = path + "." + entry.getKey();
            JsonNode item = entry.getValue();
            if (item == null || !item.isObject()) {
                fields.put(itemPath, "参数项必须为对象");
                continue;
            }
            if (!item.has("value") || item.get("value").isNull()) {
                fields.put(itemPath + ".value", "参数项缺少 value");
            }
            JsonNode source = item.get("source");
            if (source != null && !source.isNull()
                    && (!source.isTextual() || !VALID_SOURCES.contains(source.asText()))) {
                fields.put(itemPath + ".source", "source 仅允许 llm / nlu / user / default");
            }
        }
    }
}
