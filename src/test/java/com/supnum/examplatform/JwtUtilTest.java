package com.supnum.examplatform;

import com.supnum.examplatform.security.JwtUtil;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.userdetails.User;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

import static org.junit.jupiter.api.Assertions.*;

class JwtUtilTest {

    private static final String TEST_KEY = "unit-test-fixture-only-0123456789abcdef";

    @Test
    void signsShortLivedTokensWithTheConfiguredIssuer() {
        var jwt = new JwtUtil(TEST_KEY, 900_000, "supnum-test");
        var user = User.withUsername("student").password("unused").roles("STUDENT").build();
        var claims = jwt.readClaims(jwt.generateToken(user, "account-id", "STUDENT"));
        assertEquals("student", claims.getSubject());
        assertEquals("account-id", claims.get("userId", String.class));
        assertEquals("supnum-test", claims.getIssuer());
        assertEquals(900_000, claims.getExpiration().getTime() - claims.getIssuedAt().getTime());
    }

    @Test
    void rejectsSignedExpiredTokens() {
        var key = Keys.hmacShaKeyFor(TEST_KEY.getBytes(StandardCharsets.UTF_8));
        String token = Jwts.builder().issuer("supnum-test").subject("student").claim("userId", "account-id")
                .issuedAt(Date.from(Instant.now().minusSeconds(120)))
                .expiration(Date.from(Instant.now().minusSeconds(60))).signWith(key).compact();
        var jwt = new JwtUtil(TEST_KEY, 900_000, "supnum-test");
        assertThrows(ExpiredJwtException.class, () -> jwt.readClaims(token));
    }

    @Test
    void olderLongLivedTokensAreCappedByTheNewLifetime() {
        var key = Keys.hmacShaKeyFor(TEST_KEY.getBytes(StandardCharsets.UTF_8));
        String token = Jwts.builder().issuer("supnum-test").subject("student").claim("userId", "account-id")
                .issuedAt(Date.from(Instant.now().minusSeconds(1800)))
                .expiration(Date.from(Instant.now().plusSeconds(1800))).signWith(key).compact();
        var jwt = new JwtUtil(TEST_KEY, 900_000, "supnum-test");
        assertThrows(ExpiredJwtException.class, () -> jwt.readClaims(token));
    }
}
