package com.supnum.examplatform.controller;

import com.supnum.examplatform.dto.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class ApiStatusController {

    @GetMapping({"/", "/health"})
    public ApiResponse status() {
        return ApiResponse.of("SUPNUM Exam Platform API is running", List.of(
                "POST /api/auth/register",
                "POST /api/auth/login"
        ));
    }
}
