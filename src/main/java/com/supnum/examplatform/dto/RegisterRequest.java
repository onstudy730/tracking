package com.supnum.examplatform.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class RegisterRequest {

    @NotBlank(message = "Username is required")
    @Pattern(regexp = "[a-z0-9._]{3,32}", message = "Use 3 to 32 lowercase letters, digits, dots, or underscores")
    private String username;

    @NotBlank(message = "Full name is required")
    @Size(min = 2, max = 100, message = "Use 2 to 100 characters")
    private String fullName;

    @NotBlank(message = "Password is required")
    @Size(min = 8, max = 72, message = "Use 8 to 72 characters")
    @Pattern(regexp = "(?s).*[0-9].*", message = "Include at least one number")
    private String password;

    private String role; // Accepted for compatibility. Public signup always creates a student.
}
