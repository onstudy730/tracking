package com.supnum.examplatform.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtParser;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

@Component
public class JwtUtil {

    private final SecretKey key;
    private final JwtParser parser;
    private final long expirationMs;
    private final String issuer;

    public JwtUtil(@Value("${app.jwt.secret}") String secret,
                   @Value("${app.jwt.expiration-ms}") long expirationMs,
                   @Value("${app.jwt.issuer}") String issuer) {
        if (expirationMs < 1000 || expirationMs > 900_000) {
            throw new IllegalArgumentException("JWT expiration must be between 1000 and 900000 milliseconds");
        }
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.parser = Jwts.parser().verifyWith(key).requireIssuer(issuer).build();
        this.expirationMs = expirationMs;
        this.issuer = issuer;
    }

    public String generateToken(UserDetails userDetails, String userId, String role) {
        Date now = new Date();
        return Jwts.builder()
                .claim("userId", userId)
                .claim("role", role)
                .claim("sessionVersion", userDetails instanceof AccountPrincipal principal ? principal.sessionVersion() : 0L)
                .subject(userDetails.getUsername())
                .issuer(issuer)
                .issuedAt(now)
                .expiration(new Date(now.getTime() + expirationMs))
                .signWith(key)
                .compact();
    }

    public Claims readClaims(String token) {
        var parsed = parser.parseSignedClaims(token);
        Claims claims = parsed.getPayload();
        if (claims.getSubject() == null || claims.getIssuedAt() == null || claims.getExpiration() == null
                || claims.get("userId", String.class) == null) {
            throw new IllegalArgumentException("Incomplete access token");
        }
        if (System.currentTimeMillis() - claims.getIssuedAt().getTime() >= expirationMs) {
            throw new ExpiredJwtException(parsed.getHeader(), claims, "Access token lifetime elapsed");
        }
        return claims;
    }
}
