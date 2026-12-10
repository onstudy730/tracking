package com.supnum.examplatform.security;

import com.supnum.examplatform.dto.AccountResponse;
import com.supnum.examplatform.entity.User;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;

public class AccountPrincipal extends org.springframework.security.core.userdetails.User {

    private final AccountResponse account;
    private final long sessionVersion;

    public AccountPrincipal(User user) {
        super(user.getUsername(), user.getPasswordHash(), user.isActive(), true, true, true,
                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name())));
        this.account = new AccountResponse(user.getId(), user.getUsername(), user.getFullName(), user.getRole().name(),
                user.isPasswordChangeRequired());
        this.sessionVersion = user.getSessionVersion();
    }

    public AccountResponse account() {
        return account;
    }

    public long sessionVersion() {
        return sessionVersion;
    }
}
