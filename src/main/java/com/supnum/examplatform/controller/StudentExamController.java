package com.supnum.examplatform.controller;

import com.supnum.examplatform.security.AccountPrincipal;
import com.supnum.examplatform.service.StudentExamService;
import com.supnum.examplatform.service.StudentExamService.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/student")
@PreAuthorize("hasRole('STUDENT')")
@RequiredArgsConstructor
public class StudentExamController {

    private final StudentExamService service;

    @GetMapping("/exams")
    public List<ExamSummary> exams(@AuthenticationPrincipal AccountPrincipal principal) {
        return service.list(principal);
    }

    @GetMapping("/exams/{id}")
    public ExamDetail detail(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.detail(principal, id);
    }

    @PostMapping("/exams/{id}/start")
    public StartResult start(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.start(principal, id);
    }

    @GetMapping("/sessions/{sessionId}")
    public SessionView session(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId) {
        return service.session(principal, sessionId);
    }

    @PutMapping("/sessions/{sessionId}/answers/{questionId}")
    public SaveResult save(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId,
                           @PathVariable String questionId, @RequestBody AnswerRequest request) {
        return service.saveAnswer(principal, sessionId, questionId, request);
    }

    @PostMapping("/sessions/{sessionId}/answers/{questionId}/submit")
    public SavedAnswer submit(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId,
                              @PathVariable String questionId) {
        return service.submitAnswer(principal, sessionId, questionId);
    }

    @PostMapping("/sessions/{sessionId}/challenges/{challengeId}/flag")
    public FlagResult flag(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId,
                           @PathVariable String challengeId, @RequestBody FlagRequest request) {
        return service.flag(principal, sessionId, challengeId, request);
    }

    @PostMapping("/sessions/{sessionId}/challenges/{challengeId}/hints/{hintId}")
    public HintResult hint(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId,
                           @PathVariable String challengeId, @PathVariable String hintId) {
        return service.revealHint(principal, sessionId, hintId);
    }

    @GetMapping("/sessions/{sessionId}/lab")
    public LabView lab(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId) {
        return service.session(principal, sessionId).lab();
    }

    @PostMapping("/sessions/{sessionId}/lab/reset")
    public LabView resetLab(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId) {
        return service.resetLab(principal, sessionId);
    }

    @PostMapping("/sessions/{sessionId}/finish")
    public Receipt finish(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId) {
        return service.finish(principal, sessionId);
    }

    @PostMapping("/sessions/{sessionId}/events")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void event(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String sessionId,
                      @RequestBody EventRequest request) {
        service.event(principal, sessionId, request);
    }

    @GetMapping("/results")
    public List<ResultSummary> results(@AuthenticationPrincipal AccountPrincipal principal) {
        return service.results(principal);
    }

    @GetMapping("/results/{examId}")
    public ResultDetail result(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String examId) {
        return service.result(principal, examId);
    }
}
