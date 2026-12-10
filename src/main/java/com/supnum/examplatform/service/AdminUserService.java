package com.supnum.examplatform.service;

import com.supnum.examplatform.dto.ApiError;
import com.supnum.examplatform.entity.User;
import com.supnum.examplatform.entity.UserRole;
import com.supnum.examplatform.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class AdminUserService {

    private static final SecureRandom RANDOM = new SecureRandom();
    private final UserRepository users;
    private final PasswordEncoder passwords;

    @Transactional(readOnly = true)
    public List<DirectoryUser> list() {
        return users.findAll(Sort.by("fullName", "username")).stream().map(DirectoryUser::from).toList();
    }

    @Transactional(readOnly = true)
    public DirectoryUser get(String id) {
        return DirectoryUser.from(users.findById(id).orElseThrow(AdminUserService::notFound));
    }

    @Transactional
    public TemporaryPassword create(String fullName, String username, UserRole role, boolean active) {
        if (users.existsByUsername(username)) {
            throw usernameTaken();
        }
        User user = User.builder().id(UUID.randomUUID().toString()).fullName(fullName.strip())
                .username(username).role(role).active(active).build();
        String password = setTemporaryPassword(user);
        return new TemporaryPassword(DirectoryUser.from(save(user)), password);
    }

    @Transactional
    public DirectoryUser edit(String administratorId, String id, String fullName, String username, UserRole role, boolean active) {
        User user = lock(id);
        if (administratorId.equals(id) && (!active || role != UserRole.ADMIN)) {
            throw new AuthFailure(HttpStatus.CONFLICT, new ApiError("SELF_ACCESS", "Keep your own administrator account active and assigned to Admin."));
        }
        if (users.existsByUsernameAndIdNot(username, id)) {
            throw usernameTaken();
        }
        if (user.isActive() != active || user.getRole() != role || !user.getUsername().equals(username)) {
            user.setSessionVersion(user.getSessionVersion() + 1);
        }
        user.setFullName(fullName.strip());
        user.setUsername(username);
        user.setRole(role);
        user.setActive(active);
        return DirectoryUser.from(save(user));
    }

    @Transactional
    public TemporaryPassword resetPassword(String administratorId, String id) {
        requireDifferentAccount(administratorId, id);
        User user = lock(id);
        String password = setTemporaryPassword(user);
        return new TemporaryPassword(DirectoryUser.from(user), password);
    }

    @Transactional
    public DirectoryUser disable(String administratorId, String id) {
        requireDifferentAccount(administratorId, id);
        User user = lock(id);
        if (user.isActive()) {
            user.setActive(false);
            user.setSessionVersion(user.getSessionVersion() + 1);
        }
        return DirectoryUser.from(user);
    }

    private User lock(String id) {
        return users.findForUpdate(id).orElseThrow(AdminUserService::notFound);
    }

    private static void requireDifferentAccount(String administratorId, String id) {
        if (administratorId.equals(id)) {
            throw new AuthFailure(HttpStatus.CONFLICT, new ApiError("SELF_ACCESS", "Ask another administrator to perform this action on your account."));
        }
    }

    private String setTemporaryPassword(User user) {
        byte[] bytes = new byte[18];
        RANDOM.nextBytes(bytes);
        String password = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        user.setPasswordHash(passwords.encode(password));
        user.setPasswordChangeRequired(true);
        user.setSessionVersion(user.getSessionVersion() + 1);
        return password;
    }

    private User save(User user) {
        try {
            return users.saveAndFlush(user);
        } catch (DataIntegrityViolationException exception) {
            throw usernameTaken();
        }
    }

    private static AuthFailure usernameTaken() {
        return new AuthFailure(HttpStatus.CONFLICT, new ApiError("USERNAME_TAKEN", "Choose a different username.",
                Map.of("username", "This username is already taken.")));
    }

    private static AuthFailure notFound() {
        return new AuthFailure(HttpStatus.NOT_FOUND, new ApiError("USER_NOT_FOUND", "This account could not be found."));
    }

    public record DirectoryUser(String id, String fullName, String username, UserRole role, boolean active, Instant lastSignInAt) {
        static DirectoryUser from(User user) {
            LocalDateTime lastSignIn = user.getLastSignInAt();
            return new DirectoryUser(user.getId(), user.getFullName(), user.getUsername(), user.getRole(), user.isActive(),
                    lastSignIn == null ? null : lastSignIn.toInstant(ZoneOffset.UTC));
        }
    }

    public record TemporaryPassword(DirectoryUser user, String temporaryPassword) {
    }
}
