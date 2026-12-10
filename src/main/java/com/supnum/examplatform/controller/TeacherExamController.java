package com.supnum.examplatform.controller;

import com.supnum.examplatform.entity.User;
import com.supnum.examplatform.repository.UserRepository;
import com.supnum.examplatform.security.AccountPrincipal;
import com.supnum.examplatform.service.TeacherExamService;
import com.supnum.examplatform.service.TeacherExamService.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/teacher")
@PreAuthorize("hasAnyRole('TEACHER','ADMIN')")
@RequiredArgsConstructor
public class TeacherExamController {

    private final TeacherExamService service;
    private final UserRepository users;

    @GetMapping("/exams")
    public List<ExamSummary> list(@AuthenticationPrincipal AccountPrincipal principal) {
        return service.list(principal);
    }

    @PostMapping("/exams")
    @ResponseStatus(HttpStatus.CREATED)
    public ExamSummary create(@AuthenticationPrincipal AccountPrincipal principal, @RequestBody ExamDetailsRequest request) {
        return service.create(principal, request);
    }

    @GetMapping("/exams/{id}")
    public ExamDetail get(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.get(principal, id);
    }

    @PutMapping("/exams/{id}")
    public ExamDetail update(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                             @RequestBody ExamDetailsRequest request) {
        return service.update(principal, id, request);
    }

    @DeleteMapping("/exams/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        service.delete(principal, id);
    }

    @GetMapping("/exams/{id}/checklist")
    public List<String> checklist(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.publishChecklist(principal, id);
    }

    @PutMapping("/exams/{id}/schedule")
    public ExamDetail schedule(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                               @RequestBody ScheduleRequest request) {
        return service.schedule(principal, id, request);
    }

    @PostMapping("/exams/{id}/publish")
    public ExamDetail publish(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.publish(principal, id);
    }

    @PostMapping("/exams/{id}/questions")
    @ResponseStatus(HttpStatus.CREATED)
    public QuestionDto addQuestion(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                   @RequestBody QuestionRequest request) {
        return service.addQuestion(principal, id, request);
    }

    @PutMapping("/exams/{id}/questions/{questionId}")
    public QuestionDto updateQuestion(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                      @PathVariable String questionId, @RequestBody QuestionRequest request) {
        return service.updateQuestion(principal, id, questionId, request);
    }

    @DeleteMapping("/exams/{id}/questions/{questionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteQuestion(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                               @PathVariable String questionId) {
        service.deleteQuestion(principal, id, questionId);
    }

    @PutMapping("/exams/{id}/questions/reorder")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reorderQuestions(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                 @RequestBody List<String> order) {
        service.reorderQuestions(principal, id, order);
    }

    @PostMapping("/exams/{id}/challenges")
    @ResponseStatus(HttpStatus.CREATED)
    public ChallengeDto addChallenge(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                     @RequestBody ChallengeRequest request) {
        return service.addChallenge(principal, id, request);
    }

    @PutMapping("/exams/{id}/challenges/{challengeId}")
    public ChallengeDto updateChallenge(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                        @PathVariable String challengeId, @RequestBody ChallengeRequest request) {
        return service.updateChallenge(principal, id, challengeId, request);
    }

    @DeleteMapping("/exams/{id}/challenges/{challengeId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteChallenge(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                @PathVariable String challengeId) {
        service.deleteChallenge(principal, id, challengeId);
    }

    @GetMapping("/exams/{id}/progress")
    public List<ProgressRow> progress(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.progress(principal, id);
    }

    @PostMapping("/exams/{id}/extend")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void extend(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                       @RequestBody ExtendRequest request) {
        service.extend(principal, id, request.minutes() == null ? 10 : request.minutes());
    }

    @PostMapping("/exams/{id}/end")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void end(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        service.endAll(principal, id);
    }

    @GetMapping("/exams/{id}/submissions")
    public List<SubmissionRow> submissions(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.submissions(principal, id);
    }

    @GetMapping("/exams/{id}/submissions/{sessionId}")
    public SubmissionDetail submission(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                       @PathVariable String sessionId) {
        return service.submission(principal, id, sessionId);
    }

    @PutMapping("/exams/{id}/submissions/{sessionId}/grade")
    public SubmissionDetail grade(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id,
                                  @PathVariable String sessionId, @RequestBody GradeRequest request) {
        return service.grade(principal, id, sessionId, request);
    }

    @PostMapping("/exams/{id}/release-results")
    public ExamDetail release(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.release(principal, id);
    }

    @GetMapping("/exams/{id}/stats")
    public Stats stats(@AuthenticationPrincipal AccountPrincipal principal, @PathVariable String id) {
        return service.stats(principal, id);
    }

    @GetMapping("/students")
    public List<StudentOption> students() {
        return users.findAll().stream().filter(user -> user.getRole().name().equals("STUDENT"))
                .map(StudentOption::from).toList();
    }

    public record ExtendRequest(Integer minutes) {
    }

    public record StudentOption(String id, String fullName, String username, String groupName) {
        static StudentOption from(User user) {
            return new StudentOption(user.getId(), user.getFullName(), user.getUsername(), user.getGroupName());
        }
    }
}
