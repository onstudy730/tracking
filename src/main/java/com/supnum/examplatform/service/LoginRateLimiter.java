package com.supnum.examplatform.service;

import com.supnum.examplatform.dto.ApiError;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

@Component
public class LoginRateLimiter {

    private static final int LIMIT = 20;
    private static final int MAX_CLIENTS = 4096;
    private static final Duration WINDOW = Duration.ofMinutes(1);

    private final Clock clock;
    private final Map<String, Attempts> clients = new HashMap<>();
    private Instant nextCleanup = Instant.MIN;

    public LoginRateLimiter() {
        this(Clock.systemUTC());
    }

    LoginRateLimiter(Clock clock) {
        this.clock = clock;
    }

    public synchronized void check(String clientAddress) {
        Instant now = clock.instant();
        if (!now.isBefore(nextCleanup)) {
            clients.values().removeIf(attempts -> !now.isBefore(attempts.until()));
            nextCleanup = now.plus(WINDOW);
        }
        Attempts attempts = clients.get(clientAddress);
        if (attempts == null && clients.size() >= MAX_CLIENTS) {
            clients.values().removeIf(entry -> !now.isBefore(entry.until()));
            if (clients.size() >= MAX_CLIENTS) {
                throw limited();
            }
        }
        if (attempts == null || !now.isBefore(attempts.until())) {
            clients.put(clientAddress, new Attempts(1, now.plus(WINDOW)));
        } else if (attempts.count() >= LIMIT) {
            throw limited();
        } else {
            clients.put(clientAddress, new Attempts(attempts.count() + 1, attempts.until()));
        }
    }

    private static AuthFailure limited() {
        return new AuthFailure(HttpStatus.TOO_MANY_REQUESTS,
                new ApiError("LOGIN_RATE_LIMITED", "Too many sign-in attempts. Try again in a minute."));
    }

    private record Attempts(int count, Instant until) {
    }
}
