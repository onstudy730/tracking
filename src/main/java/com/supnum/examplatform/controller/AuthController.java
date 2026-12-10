package com.supnum.examplatform.controller;

import com.supnum.examplatform.dto.AccountResponse;
import com.supnum.examplatform.dto.AuthResponse;
import com.supnum.examplatform.dto.LoginRequest;
import com.supnum.examplatform.dto.RegisterRequest;
import com.supnum.examplatform.security.AccountPrincipal;
import com.supnum.examplatform.service.AuthService;
import com.supnum.examplatform.service.LoginRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final LoginRateLimiter loginRateLimiter;

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse register(@Valid @RequestBody RegisterRequest request) {
        return authService.register(request);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request, HttpServletRequest servletRequest) {
        loginRateLimiter.check(servletRequest.getRemoteAddr());
        return authService.login(request.getUsername(), request.getPassword());
    }

    @GetMapping("/me")
    @PreAuthorize("isAuthenticated()")
    public AccountResponse me(@AuthenticationPrincipal AccountPrincipal principal) {
        return principal.account();
    }

    @PostMapping("/password")
    public AuthResponse changeTemporaryPassword(@AuthenticationPrincipal AccountPrincipal principal,
                                                @Valid @RequestBody PasswordChange request) {
        return authService.changeTemporaryPassword(principal, request.password());
    }

    public record PasswordChange(@NotBlank @Size(min = 8, max = 72) @Pattern(regexp = "(?s).*[0-9].*") String password) {
    }
}
