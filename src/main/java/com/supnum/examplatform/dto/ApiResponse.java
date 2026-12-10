package com.supnum.examplatform.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;

@Data
@AllArgsConstructor
@Builder
public class ApiResponse {

    private String message;
    private Object data;

    public static ApiResponse of(String message) {
        return new ApiResponse(message, null);
    }

    public static ApiResponse of(String message, Object data) {
        return new ApiResponse(message, data);
    }
}
