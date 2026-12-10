package com.supnum.examplatform.controller;

import com.supnum.examplatform.dto.ApiError;
import com.supnum.examplatform.service.AuthFailure;
import com.supnum.examplatform.service.ExamValidationFailure;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.LinkedHashMap;
import java.util.Map;

@RestControllerAdvice
public class ApiErrorHandler {

    @ExceptionHandler(AuthFailure.class)
    public ResponseEntity<ApiError> authFailure(AuthFailure failure) {
        return ResponseEntity.status(failure.status()).body(failure.error());
    }

    @ExceptionHandler(ExamValidationFailure.class)
    public ResponseEntity<ApiError> examValidation(ExamValidationFailure failure) {
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("checklist", String.join(" ", failure.problems()));
        return ResponseEntity.badRequest().body(new ApiError("EXAM_NOT_READY", failure.getMessage(), fields));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> validation(MethodArgumentNotValidException exception) {
        Map<String, String> fields = new LinkedHashMap<>();
        exception.getBindingResult().getFieldErrors().forEach(error ->
                fields.putIfAbsent(error.getField(), error.getDefaultMessage()));
        return ResponseEntity.badRequest().body(new ApiError("VALIDATION_FAILED", "Check the highlighted fields.", fields));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiError> unreadable() {
        return ResponseEntity.badRequest().body(new ApiError("INVALID_REQUEST", "Send a valid JSON request."));
    }
}
