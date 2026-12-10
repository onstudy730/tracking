package com.supnum.examplatform.service;

import com.supnum.examplatform.dto.AccountResponse;
import com.supnum.examplatform.dto.ApiError;
import com.supnum.examplatform.dto.AuthResponse;
import com.supnum.examplatform.dto.RegisterRequest;
import com.supnum.examplatform.entity.User;
import com.supnum.examplatform.entity.UserRole;
import com.supnum.examplatform.repository.UserRepository;
import com.supnum.examplatform.security.AccountPrincipal;
import com.supnum.examplatform.security.JwtUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final AuthenticationManager authenticationManager;

    public AuthResponse register(RegisterRequest request) {
        String fullName = request.getFullName().strip();
        if (fullName.length() < 2) {
            throw fieldError("fullName", "Use at least two characters");
        }
        if (request.getPassword().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw fieldError("password", "Use a password of at most 72 UTF-8 bytes");
        }
        if (userRepository.existsByUsername(request.getUsername())) {
            throw fieldError("username", "Username already taken");
        }

        User user = User.builder()
                .id(UUID.randomUUID().toString())
                .username(request.getUsername())
                .fullName(fullName)
                .passwordHash(passwordEncoder.encode(request.getPassword()))
                .role(UserRole.STUDENT)
                .lastSignInAt(LocalDateTime.now(ZoneOffset.UTC))
                .build();
        try {
            User saved = userRepository.saveAndFlush(user);
            return issueToken(new AccountPrincipal(saved));
        } catch (DataIntegrityViolationException exception) {
            if (userRepository.existsByUsername(request.getUsername())) {
                throw fieldError("username", "Username already taken");
            }
            throw exception;
        }
    }

    public AuthResponse login(String username, String password) {
        try {
            var result = authenticationManager.authenticate(new UsernamePasswordAuthenticationToken(username, password));
            AccountPrincipal principal = (AccountPrincipal) result.getPrincipal();
            userRepository.recordSignIn(principal.account().userId(), principal.sessionVersion(), LocalDateTime.now(ZoneOffset.UTC));
            return issueToken(principal);
        } catch (BadCredentialsException | DisabledException | UsernameNotFoundException exception) {
            throw new AuthFailure(HttpStatus.UNAUTHORIZED,
                    new ApiError("INVALID_CREDENTIALS", "Wrong username or password. Check your details and try again."));
        }
    }

    @Transactional
    public AuthResponse changeTemporaryPassword(AccountPrincipal principal, String password) {
        User user = userRepository.findForUpdate(principal.account().userId())
                .filter(candidate -> candidate.isActive() && candidate.getSessionVersion() == principal.sessionVersion())
                .orElseThrow(() -> new AuthFailure(HttpStatus.UNAUTHORIZED,
                        new ApiError("INVALID_TOKEN", "Your session is invalid. Sign in again.")));
        if (!user.isPasswordChangeRequired()) {
            throw new AuthFailure(HttpStatus.CONFLICT, new ApiError("PASSWORD_CHANGE_NOT_REQUIRED", "Your password is already set."));
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw fieldError("password", "Use a password of at most 72 UTF-8 bytes");
        }
        if (passwordEncoder.matches(password, user.getPasswordHash())) {
            throw fieldError("password", "Choose a password different from your temporary password");
        }
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setPasswordChangeRequired(false);
        user.setSessionVersion(user.getSessionVersion() + 1);
        return issueToken(new AccountPrincipal(user));
    }

    private AuthResponse issueToken(AccountPrincipal principal) {
        AccountResponse account = principal.account();
        return new AuthResponse(jwtUtil.generateToken(principal, account.userId(), account.role()),
                account.userId(), account.username(), account.role());
    }

    private static AuthFailure fieldError(String field, String message) {
        return new AuthFailure(HttpStatus.BAD_REQUEST, new ApiError("VALIDATION_FAILED", message, Map.of(field, message)));
    }
}
