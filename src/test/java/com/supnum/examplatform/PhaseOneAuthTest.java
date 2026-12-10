package com.supnum.examplatform;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.supnum.examplatform.config.SecurityConfig;
import com.supnum.examplatform.controller.ApiErrorHandler;
import com.supnum.examplatform.controller.ApiStatusController;
import com.supnum.examplatform.controller.AuthController;
import com.supnum.examplatform.controller.DesignPreviewController;
import com.supnum.examplatform.entity.User;
import com.supnum.examplatform.entity.UserRole;
import com.supnum.examplatform.repository.UserRepository;
import com.supnum.examplatform.security.CustomUserDetailsService;
import com.supnum.examplatform.security.JwtAuthFilter;
import com.supnum.examplatform.security.JwtUtil;
import com.supnum.examplatform.security.SecurityErrors;
import com.supnum.examplatform.service.AuthService;
import com.supnum.examplatform.service.LoginRateLimiter;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import jakarta.servlet.Filter;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockMakers;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.support.PropertySourcesPlaceholderConfigurer;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.support.TestPropertySourceUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PhaseOneAuthTest {

    private final ObjectMapper json = new ObjectMapper();
    private final ConcurrentHashMap<String, User> users = new ConcurrentHashMap<>();
    private AnnotationConfigWebApplicationContext context;
    private MockMvc mvc;
    private JwtUtil jwt;

    @BeforeEach
    void startWebContext() {
        startWebContext(false);
    }

    private void startWebContext(boolean dev) {
        context = new AnnotationConfigWebApplicationContext();
        context.setServletContext(new MockServletContext());
        if (dev) context.getEnvironment().setActiveProfiles("dev");
        TestPropertySourceUtils.addInlinedPropertiesToEnvironment(context, "app.frontend-origin=https://frontend.example");
        context.register(WebFixture.class, SecurityConfig.class, AuthService.class, LoginRateLimiter.class,
                CustomUserDetailsService.class, JwtAuthFilter.class, SecurityErrors.class, AuthController.class,
                ApiErrorHandler.class, ApiStatusController.class, DesignPreviewController.class, RoleProbe.class);
        context.refresh();
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .addFilters(context.getBean("springSecurityFilterChain", Filter.class)).build();
        jwt = context.getBean(JwtUtil.class);
        var repository = context.getBean(UserRepository.class);
        when(repository.existsByUsername(anyString())).thenAnswer(call -> users.containsKey(call.getArgument(0)));
        when(repository.findByUsername(anyString())).thenAnswer(call -> Optional.ofNullable(users.get(call.getArgument(0))));
        when(repository.saveAndFlush(any(User.class))).thenAnswer(call -> {
            User user = call.getArgument(0);
            users.put(user.getUsername(), user);
            return user;
        });
    }

    @AfterEach
    void closeContext() {
        context.close();
    }

    @Test
    void publicRegistrationForcesStudentAndReturnsTheExistingContract() throws Exception {
        var result = mvc.perform(post("/api/auth/register").contentType("application/json")
                        .content("""
                                {"username":"student.one","fullName":"Student One","password":"password1","role":"TEACHER"}
                                """))
                .andExpect(status().isCreated()).andReturn();
        var response = json.readTree(result.getResponse().getContentAsString());
        User saved = users.get("student.one");
        assertEquals("STUDENT", response.get("role").asText());
        assertEquals("student.one", response.get("username").asText());
        assertEquals(saved.getId(), response.get("userId").asText());
        assertEquals("issued-token", response.get("token").asText());
        assertTrue(new BCryptPasswordEncoder().matches("password1", saved.getPasswordHash()));
        assertEquals(UserRole.STUDENT, saved.getRole());
    }

    @Test
    void invalidCredentialsAndInvalidSignupHaveStructuredErrors() throws Exception {
        var login = mvc.perform(post("/api/auth/login").contentType("application/json")
                .content("{\"username\":\"missing\",\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized()).andReturn();
        assertEquals("INVALID_CREDENTIALS", json.readTree(login.getResponse().getContentAsString()).get("code").asText());

        var signup = mvc.perform(post("/api/auth/register").contentType("application/json")
                .content("{\"username\":\"UPPER\",\"password\":\"short\",\"fullName\":\"A\"}"))
                .andExpect(status().isBadRequest()).andReturn();
        var fields = json.readTree(signup.getResponse().getContentAsString()).get("fieldErrors");
        assertTrue(fields.has("username") && fields.has("fullName") && fields.has("password"));
        assertTrue(users.isEmpty());
    }

    @Test
    void existingAccountCanSignInWithTheOriginalResponseContract() throws Exception {
        users.put("OldStudent", User.builder().id("legacy-id").username("OldStudent").fullName("Legacy Student")
                .passwordHash(new BCryptPasswordEncoder().encode("oldpass")).role(UserRole.STUDENT).build());
        var login = mvc.perform(post("/api/auth/login").contentType("application/json")
                        .content("{\"username\":\"OldStudent\",\"password\":\"oldpass\"}"))
                .andExpect(status().isOk()).andReturn();
        var account = json.readTree(login.getResponse().getContentAsString());
        assertEquals("issued-token", account.get("token").asText());
        assertEquals("legacy-id", account.get("userId").asText());
        assertEquals("OldStudent", account.get("username").asText());
        assertEquals("STUDENT", account.get("role").asText());
    }

    @Test
    void liveAccountRoleDeterminesApiAccessAndMeResponse() throws Exception {
        users.put("student", User.builder().id("identity").username("student").fullName("Student One")
                .passwordHash("irrelevant").role(UserRole.STUDENT).build());
        Claims claims = mock(Claims.class, withSettings().mockMaker(MockMakers.SUBCLASS));
        when(claims.getSubject()).thenReturn("student");
        when(claims.get("userId", String.class)).thenReturn("identity");
        when(claims.get("role", String.class)).thenReturn("ADMIN");
        when(jwt.readClaims("student-token")).thenReturn(claims);
        var me = mvc.perform(get("/api/auth/me").header("Authorization", "Bearer student-token"))
                .andExpect(status().isOk()).andReturn();
        var account = json.readTree(me.getResponse().getContentAsString());
        assertEquals("STUDENT", account.get("role").asText());
        assertEquals("Student One", account.get("fullName").asText());
        assertFalse(account.has("passwordHash"));
        mvc.perform(get("/api/teacher/probe").header("Authorization", "Bearer student-token"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/student/probe").header("Authorization", "Bearer student-token"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/auth/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void expiredTokensAndRateLimitsHaveExplicitStatuses() throws Exception {
        when(jwt.readClaims("expired")).thenThrow(new ExpiredJwtException(null, null, "expired"));
        var expired = mvc.perform(get("/api/auth/me").header("Authorization", "Bearer expired"))
                .andExpect(status().isUnauthorized()).andReturn();
        assertEquals("SESSION_EXPIRED", json.readTree(expired.getResponse().getContentAsString()).get("code").asText());
        for (int index = 0; index < 20; index++) {
            context.getBean(LoginRateLimiter.class).check("127.0.0.1");
        }
        mvc.perform(post("/api/auth/login").contentType("application/json")
                .content("{\"username\":\"student\",\"password\":\"guess\"}"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void prototypesRequireDevAndCorsAllowsOnlyTheConfiguredOrigin() throws Exception {
        mvc.perform(get("/prototypes/2")).andExpect(status().isNotFound());
        mvc.perform(options("/api/auth/register").header("Origin", "https://frontend.example")
                .header("Access-Control-Request-Method", "POST")).andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://frontend.example"));
        mvc.perform(options("/api/auth/register").header("Origin", "https://other.example")
                .header("Access-Control-Request-Method", "POST")).andExpect(status().isForbidden());
        context.close();
        startWebContext(true);
        mvc.perform(get("/prototypes")).andExpect(redirectedUrl("/prototypes/2"));
        mvc.perform(get("/prototypes/2")).andExpect(status().isOk());
        mvc.perform(get("/prototypes/1")).andExpect(status().isNotFound());
        mvc.perform(get("/prototypes/3")).andExpect(status().isNotFound());
        mvc.perform(get("/prototypes/assets/lucide.min.js")).andExpect(status().isOk());
        mvc.perform(get("/prototypes/assets/missing.js")).andExpect(status().isNotFound());
    }

    @Configuration
    @EnableWebMvc
    static class WebFixture {
        @Bean static PropertySourcesPlaceholderConfigurer placeholders() {
            return new PropertySourcesPlaceholderConfigurer();
        }
        @Bean ObjectMapper mapper() { return new ObjectMapper(); }
        @Bean UserRepository repository() {
            return mock(UserRepository.class, withSettings().mockMaker(MockMakers.SUBCLASS));
        }
        @Bean JwtUtil jwt() {
            var mock = mock(JwtUtil.class, withSettings().mockMaker(MockMakers.SUBCLASS));
            when(mock.generateToken(any(), anyString(), anyString())).thenReturn("issued-token");
            return mock;
        }
    }

    @RestController
    static class RoleProbe {
        @GetMapping("/api/teacher/probe")
        @PreAuthorize("hasAnyRole('TEACHER', 'ADMIN')")
        String teacher() { return "teacher"; }

        @GetMapping("/api/student/probe")
        @PreAuthorize("hasRole('STUDENT')")
        String student() { return "student"; }
    }
}
