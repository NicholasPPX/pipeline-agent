package com.pipechina.pipelineagent.service;

import java.util.Map;

public class StreamValidationException extends RuntimeException {

    private final String code;
    private final Map<String, String> fields;

    public StreamValidationException(String message, Map<String, String> fields) {
        super(message);
        this.code = "VALIDATION_ERROR";
        this.fields = fields;
    }

    public StreamValidationException(String code, String message) {
        super(message);
        this.code = code;
        this.fields = null;
    }

    public String getCode() {
        return code;
    }

    public Map<String, String> getFields() {
        return fields;
    }
}
