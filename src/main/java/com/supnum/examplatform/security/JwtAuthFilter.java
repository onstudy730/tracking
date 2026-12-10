package com.supnum.examplatform.security;

import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.lang.NonNull;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
@RequiredArgsConstructor
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtUtil jwtUtil;
    private final CustomUserDetailsService accounts;
    private final SecurityErrors errors;

    @Override
    protected boolean shouldNotFilter(@NonNull HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return !path.startsWith("/api/") || path.equals("/api/auth/login") || path.equals("/api/auth/register");
    }

    @Override
    protected void doFilterInternal(@NonNull HttpServletRequest request, @NonNull HttpServletResponse response,
                                    @NonNull FilterChain chain) throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.regionMatches(true, 0, "Bearer ", 0, 7)) {
            try {
                var claims = jwtUtil.readClaims(header.substring(7));
                var principal = accounts.loadUserByUsername(claims.getSubject());
                Long version = claims.get("sessionVersion", Long.class);
                if (!principal.isEnabled() || !principal.account().userId().equals(claims.get("userId", String.class))
                        || principal.sessionVersion() != (version == null ? 0L : version)) {
                    throw new IllegalArgumentException("Account mismatch");
                }
                String path = request.getRequestURI().substring(request.getContextPath().length());
                if (principal.account().passwordChangeRequired() && !path.equals("/api/auth/me")
                        && !path.equals("/api/auth/password")) {
                    errors.write(response, 403, "PASSWORD_CHANGE_REQUIRED", "Change your temporary password to continue.");
                    return;
                }
                principal.eraseCredentials();
                var authentication = UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.getAuthorities());
                SecurityContextHolder.getContext().setAuthentication(authentication);
            } catch (ExpiredJwtException exception) {
                errors.write(response, 401, "SESSION_EXPIRED", "Your session expired. Sign in again.");
                return;
            } catch (JwtException | IllegalArgumentException | UsernameNotFoundException exception) {
                errors.write(response, 401, "INVALID_TOKEN", "Your session is invalid. Sign in again.");
                return;
            }
        }
        chain.doFilter(request, response);
    }
}
