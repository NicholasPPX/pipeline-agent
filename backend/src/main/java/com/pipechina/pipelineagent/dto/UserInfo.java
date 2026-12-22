package com.pipechina.pipelineagent.dto;

import com.pipechina.pipelineagent.domain.User;
import java.time.Instant;

public class UserInfo {

    private Long id;
    private String username;
    private Instant createdAt;

    public static UserInfo from(User user) {
        UserInfo info = new UserInfo();
        info.setId(user.getId());
        info.setUsername(user.getUsername());
        info.setCreatedAt(user.getCreatedAt());
        return info;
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

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}
