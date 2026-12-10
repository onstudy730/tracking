package com.supnum.examplatform.service;

import com.supnum.examplatform.dto.ApiError;
import org.springframework.http.HttpStatus;

public class AuthFailure extends RuntimeException {

    private final HttpStatus status;
    private final ApiError error;

    public AuthFailure(HttpStatus status, ApiError error) {
        super(error.message());
        this.status = status;
        this.error = error;
    }

    public HttpStatus status() {
        return status;
    }

    public ApiError error() {
        return error;
    }
}
