package com.supnum.examplatform.dto;

public record AccountResponse(String userId, String username, String fullName, String role,
                              boolean passwordChangeRequired) {
}
