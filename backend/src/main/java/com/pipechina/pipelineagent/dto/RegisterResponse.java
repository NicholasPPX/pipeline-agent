package com.pipechina.pipelineagent.dto;

public class RegisterResponse {

    private Long id;
    private String username;
    private String createdAt;

    public static RegisterResponse from(UserInfo info) {
        RegisterResponse response = new RegisterResponse();
        response.setId(info.getId());
        response.setUsername(info.getUsername());
        response.setCreatedAt(info.getCreatedAt() == null ? null : info.getCreatedAt().toString());
        return response;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getUsername() {
        return username;
    }

    public void setUsername(String username) {
        this.username = username;
    }

    public String getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(String createdAt) {
        this.createdAt = createdAt;
    }
}
