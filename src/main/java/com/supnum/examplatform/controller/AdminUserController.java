package com.supnum.examplatform.controller;

import com.supnum.examplatform.entity.UserRole;
import com.supnum.examplatform.security.AccountPrincipal;
import com.supnum.examplatform.service.AdminUserService;
import com.supnum.examplatform.service.AdminUserService.DirectoryUser;
import com.supnum.examplatform.service.AdminUserService.TemporaryPassword;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/users")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminUserController {

    private final AdminUserService users;

    @GetMapping
    public List<DirectoryUser> list() {
        return users.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TemporaryPassword create(@Valid @RequestBody UserFields fields) {
        return users.create(fields.fullName(), fields.username(), fields.role(), fields.active());
    }

    @GetMapping("/{id}")
    public DirectoryUser get(@PathVariable String id) {
        return users.get(id);
    }

    @PutMapping("/{id}")
    public DirectoryUser edit(@AuthenticationPrincipal AccountPrincipal administrator, @PathVariable String id,
                              @Valid @RequestBody UserFields fields) {
        return users.edit(administrator.account().userId(), id, fields.fullName(), fields.username(), fields.role(), fields.active());
    }

    @PostMapping("/{id}/reset-password")
    public TemporaryPassword reset(@AuthenticationPrincipal AccountPrincipal administrator, @PathVariable String id) {
        return users.resetPassword(administrator.account().userId(), id);
    }

    @PostMapping("/{id}/disable")
    public DirectoryUser disable(@AuthenticationPrincipal AccountPrincipal administrator, @PathVariable String id) {
        return users.disable(administrator.account().userId(), id);
    }

    public record UserFields(@NotBlank @Size(max = 128) String fullName,
                             @NotBlank @Pattern(regexp = "[a-zA-Z0-9._@+\\-]{3,64}") String username,
                             @NotNull UserRole role, @NotNull Boolean active) {
    }
}
