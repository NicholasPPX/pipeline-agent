package com.pipechina.pipelineagent.api;

import com.pipechina.pipelineagent.dto.LoginRequest;
import com.pipechina.pipelineagent.dto.LoginResponse;
import com.pipechina.pipelineagent.dto.RegisterRequest;
import com.pipechina.pipelineagent.dto.RegisterResponse;
import com.pipechina.pipelineagent.dto.UserInfo;
import com.pipechina.pipelineagent.repository.UserRepository;
import com.pipechina.pipelineagent.security.AuthenticatedUser;
import com.pipechina.pipelineagent.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final UserRepository userRepository;

    public AuthController(AuthService authService, UserRepository userRepository) {
        this.authService = authService;
        this.userRepository = userRepository;
    }

    @PostMapping("/register")
    public ResponseEntity<RegisterResponse> register(@Valid @RequestBody RegisterRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(authService.register(request));
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    @GetMapping("/me")
    public UserInfo me(@AuthenticationPrincipal AuthenticatedUser currentUser) {
        return UserInfo.from(userRepository.findById(currentUser.getUserId())
                .orElseThrow(() -> new IllegalStateException("令牌对应用户不存在")));
    }
}
