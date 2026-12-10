package com.supnum.examplatform.service;

import com.supnum.examplatform.dto.ApiError;
import com.supnum.examplatform.entity.*;
import com.supnum.examplatform.repository.*;
import com.supnum.examplatform.security.AccountPrincipal;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class TeacherExamService {

    private final ExamRepository exams;
    private final ExamQuestionRepository questions;
    private final ChallengeRepository challenges;
    private final ChallengeHintRepository hints;
    private final ExamSessionRepository sessions;
    private final ExamEnrollmentRepository enrollments;
    private final SessionAnswerRepository answers;
    private final SessionHintRepository sessionHints;
    private final FlagInstanceRepository flags;
    private final SubmissionRepository submissions;
    private final UserRepository users;

    // ---------------------------------------------------------------- exams

    @Transactional(readOnly = true)
    public List<ExamSummary> list(AccountPrincipal principal) {
        List<Exam> found = isAdmin(principal) ? exams.findAllByOrderByStartTimeDesc()
                : exams.findByOwnerIdOrderByStartTimeDesc(principal.account().userId());
        return found.stream().map(this::summary).toList();
    }

    @Transactional
    public ExamSummary create(AccountPrincipal principal, ExamDetailsRequest request) {
        LocalDateTime start = request.startTime() == null ? LocalDateTime.now(ZoneOffset.UTC).plusDays(1) : request.startTime();
        LocalDateTime end = request.endTime() == null ? start.plusHours(2) : request.endTime();
        Exam exam = Exam.builder().id(UUID.randomUUID().toString())
                .title(request.title() == null || request.title().isBlank() ? "Untitled exam" : request.title().strip())
                .type(request.type() == null ? ExamType.L1_CODING : request.type())
                .description(request.description())
                .instructions(request.instructions())
                .durationMinutes(request.durationMinutes() == null || request.durationMinutes() < 1 ? 60 : request.durationMinutes())
                .startTime(start).endTime(end)
                .owner(users.getReferenceById(principal.account().userId()))
                .status(ExamStatus.DRAFT)
                .build();
        return summary(exams.saveAndFlush(exam));
    }

    @Transactional
    public ExamDetail get(AccountPrincipal principal, String examId) {
        return detail(owned(principal, examId));
    }

    @Transactional
    public ExamDetail update(AccountPrincipal principal, String examId, ExamDetailsRequest request) {
        Exam exam = owned(principal, examId);
        if (request.title() != null && !request.title().isBlank()) exam.setTitle(request.title().strip());
        if (request.type() != null) exam.setType(request.type());
        exam.setDescription(request.description());
        exam.setInstructions(request.instructions());
        if (request.durationMinutes() != null && request.durationMinutes() > 0) exam.setDurationMinutes(request.durationMinutes());
        exams.save(exam);
        return detail(exam);
    }

    @Transactional
    public void delete(AccountPrincipal principal, String examId) {
        Exam exam = owned(principal, examId);
        if (exam.getStatus() != ExamStatus.DRAFT) {
            throw failure(HttpStatus.CONFLICT, "EXAM_PUBLISHED", "Only draft exams can be deleted.");
        }
        exams.delete(exam);
    }

    @Transactional
    public ExamDetail schedule(AccountPrincipal principal, String examId, ScheduleRequest request) {
        Exam exam = owned(principal, examId);
        if (request.startTime() != null) exam.setStartTime(request.startTime());
        if (request.endTime() != null) exam.setEndTime(request.endTime());
        if (request.durationMinutes() != null && request.durationMinutes() > 0) exam.setDurationMinutes(request.durationMinutes());
        exam.setGroupName(blankToNull(request.groupName()));
        exam.setAllowResume(request.allowResume() == null || request.allowResume());
        exam.setShowClassAverage(request.showClassAverage() == null || request.showClassAverage());
        exam.setMonitoringEnabled(Boolean.TRUE.equals(request.monitoringEnabled()));
        if (exam.getStartTime().isAfter(exam.getEndTime())) {
            throw failure(HttpStatus.BAD_REQUEST, "INVALID_SCHEDULE", "The opening time must be before the closing time.");
        }
        if (request.studentIds() != null) {
            enrollments.findByExamId(examId).forEach(enrollments::delete);
            for (String studentId : new LinkedHashSet<>(request.studentIds())) {
                User student = users.findById(studentId)
                        .orElseThrow(() -> failure(HttpStatus.BAD_REQUEST, "STUDENT_NOT_FOUND", "A selected student does not exist."));
                if (student.getRole() != UserRole.STUDENT) {
                    throw failure(HttpStatus.BAD_REQUEST, "NOT_A_STUDENT", "Only students can be enrolled.");
                }
                enrollments.save(ExamEnrollment.builder().id(UUID.randomUUID().toString()).exam(exam).student(student).build());
            }
        }
        exams.save(exam);
        return detail(exam);
    }

    @Transactional
    public ExamDetail publish(AccountPrincipal principal, String examId) {
        Exam exam = owned(principal, examId);
        List<String> problems = publishProblems(exam);
        if (!problems.isEmpty()) {
            throw new ExamValidationFailure(problems);
        }
        exam.setStatus(ExamStatus.PUBLISHED);
        exam.setPublishedAt(LocalDateTime.now(ZoneOffset.UTC));
        exams.save(exam);
        return detail(exam);
    }

    @Transactional
    public List<String> publishChecklist(AccountPrincipal principal, String examId) {
        return publishProblems(owned(principal, examId));
    }

    private List<String> publishProblems(Exam exam) {
        List<String> problems = new ArrayList<>();
        if (exam.getTitle() == null || exam.getTitle().isBlank()) problems.add("Add an exam title.");
        int count = exam.getType() == ExamType.L1_CODING
                ? (int) questions.countByExamId(exam.getId())
                : (int) challenges.countByExamId(exam.getId());
        if (count == 0) problems.add(exam.getType() == ExamType.L1_CODING
                ? "Add at least one coding question." : "Add at least one challenge.");
        if (exam.getStartTime() == null || exam.getEndTime() == null || !exam.getStartTime().isBefore(exam.getEndTime())) {
            problems.add("Set an opening and closing time in the right order.");
        }
        if (exam.getDurationMinutes() < 1) problems.add("Set a duration of at least one minute.");
        return problems;
    }

    // ------------------------------------------------------------ questions

    @Transactional
    public QuestionDto addQuestion(AccountPrincipal principal, String examId, QuestionRequest request) {
        Exam exam = owned(principal, examId);
        if (exam.getType() != ExamType.L1_CODING) throw wrongFormat();
        ExamQuestion question = ExamQuestion.builder().id(UUID.randomUUID().toString()).exam(exam)
                .orderIndex((int) questions.countByExamId(examId)).build();
        apply(question, request);
        return questionDto(questions.saveAndFlush(question));
    }

    @Transactional
    public QuestionDto updateQuestion(AccountPrincipal principal, String examId, String questionId, QuestionRequest request) {
        Exam exam = owned(principal, examId);
        ExamQuestion question = question(exam, questionId);
        apply(question, request);
        return questionDto(questions.saveAndFlush(question));
    }

    @Transactional
    public void deleteQuestion(AccountPrincipal principal, String examId, String questionId) {
        Exam exam = owned(principal, examId);
        questions.delete(question(exam, questionId));
    }

    @Transactional
    public void reorderQuestions(AccountPrincipal principal, String examId, List<String> order) {
        Exam exam = owned(principal, examId);
        List<ExamQuestion> list = questions.findByExamIdOrderByOrderIndexAsc(examId);
        int index = 0;
        for (String id : order) {
            ExamQuestion question = list.stream().filter(item -> item.getId().equals(id)).findFirst().orElse(null);
            if (question != null) question.setOrderIndex(index++);
        }
        questions.saveAll(list);
    }

    // ----------------------------------------------------------- challenges

    @Transactional
    public ChallengeDto addChallenge(AccountPrincipal principal, String examId, ChallengeRequest request) {
        Exam exam = owned(principal, examId);
        if (exam.getType() != ExamType.L2_CTF) throw wrongFormat();
        Challenge challenge = Challenge.builder().id(UUID.randomUUID().toString()).exam(exam)
                .orderIndex((int) challenges.countByExamId(examId)).build();
        apply(challenge, request);
        return challengeDto(challenges.saveAndFlush(challenge));
    }

    @Transactional
    public ChallengeDto updateChallenge(AccountPrincipal principal, String examId, String challengeId, ChallengeRequest request) {
        Exam exam = owned(principal, examId);
        Challenge challenge = challenge(exam, challengeId);
        apply(challenge, request);
        return challengeDto(challenges.saveAndFlush(challenge));
    }

    @Transactional
    public void deleteChallenge(AccountPrincipal principal, String examId, String challengeId) {
        Exam exam = owned(principal, examId);
        challenges.delete(challenge(exam, challengeId));
    }

    // ------------------------------------------------------------ progress

    @Transactional
    public List<ProgressRow> progress(AccountPrincipal principal, String examId) {
        Exam exam = owned(principal, examId);
        List<ExamSession> list = sessions.findByExamId(examId);
        for (ExamSession session : list) closeIfExpired(session);
        return list.stream().sorted(Comparator.comparing(session -> session.getStudent().getFullName()))
                .map(session -> progressRow(exam, session)).toList();
    }

    @Transactional
    public void extend(AccountPrincipal principal, String examId, int minutes) {
        owned(principal, examId);
        if (minutes < 1 || minutes > 120) throw failure(HttpStatus.BAD_REQUEST, "INVALID_EXTENSION", "Add between 1 and 120 minutes.");
        List<ExamSession> active = sessions.findByExamIdAndStatusIn(examId, List.of(SessionStatus.IN_PROGRESS));
        for (ExamSession session : active) {
            LocalDateTime base = session.getDeadlineAt() == null ? LocalDateTime.now(ZoneOffset.UTC) : session.getDeadlineAt();
            session.setDeadlineAt(base.plusMinutes(minutes));
        }
        sessions.saveAll(active);
    }

    @Transactional
    public void endAll(AccountPrincipal principal, String examId) {
        owned(principal, examId);
        List<ExamSession> active = sessions.findByExamIdAndStatusIn(examId, List.of(SessionStatus.IN_PROGRESS, SessionStatus.NOT_STARTED));
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        for (ExamSession session : active) {
            if (session.getStartedAt() != null) {
                session.setStatus(SessionStatus.COMPLETED);
                session.setEndedAt(now);
            }
        }
        sessions.saveAll(active);
    }

    @Transactional
    public List<SubmissionRow> submissions(AccountPrincipal principal, String examId) {
        Exam exam = owned(principal, examId);
        List<ExamSession> list = sessions.findByExamId(examId);
        return list.stream().sorted(Comparator.comparing(session -> session.getStudent().getFullName()))
                .map(session -> submissionRow(exam, session)).toList();
    }

    @Transactional
    public SubmissionDetail submission(AccountPrincipal principal, String examId, String sessionId) {
        Exam exam = owned(principal, examId);
        ExamSession session = sessions.findById(sessionId)
                .filter(candidate -> candidate.getExam().getId().equals(examId))
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "SESSION_NOT_FOUND", "This exam session could not be found."));
        return submissionDetail(exam, session);
    }

    @Transactional
    public SubmissionDetail grade(AccountPrincipal principal, String examId, String sessionId, GradeRequest request) {
        Exam exam = owned(principal, examId);
        ExamSession session = sessions.findById(sessionId)
                .filter(candidate -> candidate.getExam().getId().equals(examId))
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "SESSION_NOT_FOUND", "This exam session could not be found."));
        if (request.answers() != null) {
            for (GradeAnswer grade : request.answers()) {
                SessionAnswer answer = answers.findBySessionIdAndQuestionId(sessionId, grade.questionId())
                        .orElseThrow(() -> failure(HttpStatus.BAD_REQUEST, "ANSWER_NOT_FOUND", "One graded answer no longer exists."));
                ExamQuestion question = answer.getQuestion();
                int score = grade.score() == null ? 0 : grade.score();
                if (score < 0 || score > question.getPoints()) {
                    throw failure(HttpStatus.BAD_REQUEST, "SCORE_OUT_OF_RANGE",
                            "Scores must be between 0 and the question maximum.");
                }
                answer.setScore(score);
                answer.setFeedback(grade.feedback());
                answer.setGradedAt(LocalDateTime.now(ZoneOffset.UTC));
                answers.save(answer);
            }
        }
        return submissionDetail(exam, session);
    }

    @Transactional
    public ExamDetail release(AccountPrincipal principal, String examId) {
        Exam exam = owned(principal, examId);
        if (exam.getResultsReleasedAt() == null) {
            exam.setResultsReleasedAt(LocalDateTime.now(ZoneOffset.UTC));
            exams.save(exam);
        }
        return detail(exam);
    }

    @Transactional
    public Stats stats(AccountPrincipal principal, String examId) {
        Exam exam = owned(principal, examId);
        List<ExamSession> completed = sessions.findByExamId(examId).stream()
                .filter(session -> session.getStatus() == SessionStatus.COMPLETED).toList();
        List<Integer> scores = completed.stream().map(session -> score(exam, session)).toList();
        int max = maxScore(exam);
        double average = scores.stream().mapToInt(Integer::intValue).average().orElse(0);
        int highest = scores.stream().mapToInt(Integer::intValue).max().orElse(0);
        long passed = scores.stream().filter(score -> max > 0 && score * 100 >= max * 50).count();
        int buckets = 10;
        int[] distribution = new int[buckets];
        for (int score : scores) {
            int bucket = max <= 0 ? 0 : Math.min(buckets - 1, score * buckets / (max + 1));
            distribution[bucket]++;
        }
        return new Stats(completed.size(), max, Math.round(average * 10) / 10.0, highest,
                completed.isEmpty() ? 0 : Math.round(passed * 1000.0 / completed.size()) / 10.0,
                Arrays.stream(distribution).boxed().toList(), exam.getResultsReleasedAt() != null);
    }

    // ------------------------------------------------------------- mapping

    private ExamSummary summary(Exam exam) {
        List<ExamSession> list = sessions.findByExamId(exam.getId());
        long graded = list.stream().filter(session -> session.getStatus() == SessionStatus.COMPLETED).count();
        return new ExamSummary(exam.getId(), exam.getTitle(), exam.getType(), exam.getStatus(),
                exam.getGroupName(), exam.getStartTime(), exam.getEndTime(), exam.getDurationMinutes(),
                (int) (exam.getType() == ExamType.L1_CODING ? questions.countByExamId(exam.getId()) : challenges.countByExamId(exam.getId())),
                list.size(), (int) graded, exam.getResultsReleasedAt() != null,
                exam.getOwner() == null ? null : exam.getOwner().getFullName());
    }

    private ExamDetail detail(Exam exam) {
        List<QuestionDto> questionDtos = questions.findByExamIdOrderByOrderIndexAsc(exam.getId()).stream().map(this::questionDto).toList();
        List<ChallengeDto> challengeDtos = challenges.findByExamIdOrderByOrderIndexAsc(exam.getId()).stream().map(this::challengeDto).toList();
        List<String> enrolled = enrollments.findByExamId(exam.getId()).stream().map(item -> item.getStudent().getId()).toList();
        return new ExamDetail(exam.getId(), exam.getTitle(), exam.getType(), exam.getStatus(), exam.getDescription(),
                exam.getInstructions(), exam.getDurationMinutes(), exam.getGroupName(), exam.getStartTime(), exam.getEndTime(),
                exam.isAllowResume(), exam.isShowClassAverage(), exam.isMonitoringEnabled(),
                exam.getPublishedAt(), exam.getResultsReleasedAt(),
                questionDtos, challengeDtos, enrolled, publishProblems(exam));
    }

    private QuestionDto questionDto(ExamQuestion question) {
        List<TestDto> tests = question.getTests().stream()
                .sorted(Comparator.comparingInt(QuestionTest::getOrderIndex))
                .map(test -> new TestDto(test.getId(), test.getOrderIndex(), test.getInputText(), test.getExpectedOutput(), test.isHidden()))
                .toList();
        return new QuestionDto(question.getId(), question.getOrderIndex(), question.getTitle(), question.getStatement(),
                question.getPoints(), Arrays.stream(question.getAllowedLanguages().split(","))
                        .map(String::trim).filter(value -> !value.isEmpty()).toList(),
                question.getStarterCode(), question.getTimeLimitSeconds(), tests);
    }

    private ChallengeDto challengeDto(Challenge challenge) {
        List<HintDto> hintDtos = hints.findByChallengeIdOrderByOrderIndexAsc(challenge.getId()).stream()
                .map(hint -> new HintDto(hint.getId(), hint.getOrderIndex(), hint.getText(), hint.getCost())).toList();
        return new ChallengeDto(challenge.getId(), challenge.getOrderIndex(), challenge.getTitle(), challenge.getDescription(),
                challenge.getPoints(), challenge.getCategory(), challenge.getDifficulty(), challenge.isCaseSensitive(),
                challenge.getMaxAttempts(), challenge.getLabTemplate(), challenge.getLabPort(),
                challenge.getFlagHash() != null && !challenge.getFlagHash().isBlank(), hintDtos);
    }

    private ProgressRow progressRow(Exam exam, ExamSession session) {
        List<SessionAnswer> sessionAnswers = answers.findBySessionId(session.getId());
        long submitted = sessionAnswers.stream().filter(answer -> answer.getSubmittedAt() != null).count();
        int total = exam.getType() == ExamType.L1_CODING
                ? (int) questions.countByExamId(exam.getId()) : (int) challenges.countByExamId(exam.getId());
        boolean attention = session.getStatus() == SessionStatus.IN_PROGRESS
                && session.getLastSaveAt() != null
                && session.getLastSaveAt().isBefore(LocalDateTime.now(ZoneOffset.UTC).minusMinutes(30));
        return new ProgressRow(session.getId(), session.getStudent().getFullName(), session.getStudent().getUsername(),
                session.getStatus(), submitted, total, session.getLastSaveAt(), attention,
                score(exam, session), maxScore(exam), session.getStartedAt(), session.getDeadlineAt());
    }

    private SubmissionRow submissionRow(Exam exam, ExamSession session) {
        List<SessionAnswer> sessionAnswers = answers.findBySessionId(session.getId());
        long submitted = sessionAnswers.stream().filter(answer -> answer.getSubmittedAt() != null).count();
        long graded = sessionAnswers.stream().filter(answer -> answer.getScore() != null).count();
        boolean pendingGrading = session.getStatus() == SessionStatus.COMPLETED
                && sessionAnswers.stream().anyMatch(answer -> answer.getScore() == null
                        && (answer.getSubmittedAt() != null || (answer.getCode() != null && !answer.getCode().isBlank())));
        int total = exam.getType() == ExamType.L1_CODING
                ? (int) questions.countByExamId(exam.getId()) : (int) challenges.countByExamId(exam.getId());
        return new SubmissionRow(session.getId(), session.getStudent().getFullName(), session.getStudent().getUsername(),
                session.getStatus(), (int) submitted, (int) graded, total, score(exam, session), maxScore(exam),
                session.getEndedAt(), pendingGrading);
    }

    private SubmissionDetail submissionDetail(Exam exam, ExamSession session) {
        List<GradeItem> items = new ArrayList<>();
        if (exam.getType() == ExamType.L1_CODING) {
            for (ExamQuestion question : questions.findByExamIdOrderByOrderIndexAsc(exam.getId())) {
                SessionAnswer answer = answers.findBySessionIdAndQuestionId(session.getId(), question.getId()).orElse(null);
                items.add(new GradeItem(question.getId(), question.getTitle(), question.getPoints(),
                        answer == null ? null : answer.getLanguage(), answer == null ? null : answer.getCode(),
                        answer == null ? null : answer.getScore(), answer == null ? null : answer.getFeedback(),
                        answer != null && answer.getSubmittedAt() != null, null, 0));
            }
        } else {
            Map<String, FlagInstance> solved = flags.findBySessionId(session.getId()).stream()
                    .collect(Collectors.toMap(flag -> flag.getChallenge().getId(), flag -> flag, (a, b) -> a));
            for (Challenge challenge : challenges.findByExamIdOrderByOrderIndexAsc(exam.getId())) {
                FlagInstance instance = solved.get(challenge.getId());
                long attempts = instance == null ? 0 : submissions.countByFlagInstanceId(instance.getId());
                items.add(new GradeItem(challenge.getId(), challenge.getTitle(), challenge.getPoints(), null, null,
                        null, null, instance != null && instance.getCapturedAt() != null,
                        challenge.getCategory(), (int) attempts));
            }
        }
        return new SubmissionDetail(session.getId(), session.getStudent().getId(), session.getStudent().getFullName(),
                session.getExam().getType(), session.getStatus(), session.getStartedAt(), session.getEndedAt(),
                score(exam, session), maxScore(exam), items);
    }

    private void apply(ExamQuestion question, QuestionRequest request) {
        question.setTitle(request.title() == null || request.title().isBlank() ? "Untitled question" : request.title().strip());
        question.setStatement(request.statement() == null ? "" : request.statement());
        question.setPoints(request.points() == null ? 10 : Math.max(1, request.points()));
        List<String> languages = request.allowedLanguages() == null || request.allowedLanguages().isEmpty()
                ? List.of("JAVA", "PHP") : request.allowedLanguages();
        question.setAllowedLanguages(languages.stream().map(String::toUpperCase).distinct().collect(Collectors.joining(",")));
        question.setStarterCode(request.starterCode());
        question.setTimeLimitSeconds(request.timeLimitSeconds() == null ? 2 : Math.max(1, request.timeLimitSeconds()));
        question.getTests().clear();
        if (request.tests() != null) {
            int index = 0;
            for (TestRequest test : request.tests()) {
                question.getTests().add(QuestionTest.builder().id(UUID.randomUUID().toString()).question(question)
                        .orderIndex(index++).inputText(test.input()).expectedOutput(test.expectedOutput())
                        .hidden(Boolean.TRUE.equals(test.hidden())).build());
            }
        }
    }

    private void apply(Challenge challenge, ChallengeRequest request) {
        challenge.setTitle(request.title() == null || request.title().isBlank() ? "Untitled challenge" : request.title().strip());
        challenge.setDescription(request.description() == null ? "" : request.description());
        challenge.setPoints(request.points() == null ? 100 : Math.max(1, request.points()));
        challenge.setCategory(request.category());
        challenge.setDifficulty(request.difficulty());
        challenge.setCaseSensitive(request.caseSensitive() == null || request.caseSensitive());
        challenge.setMaxAttempts(request.maxAttempts() == null ? 10 : Math.max(1, request.maxAttempts()));
        challenge.setLabTemplate(request.labTemplate());
        challenge.setLabPort(request.labPort());
        if (request.flag() != null && !request.flag().isBlank()) {
            String salt = Flags.newSalt();
            challenge.setFlagSalt(salt);
            challenge.setFlagHash(Flags.hash(salt, request.flag(), challenge.isCaseSensitive()));
        }
        challenge.getHints().clear();
        if (request.hints() != null) {
            int index = 0;
            for (HintRequest hint : request.hints()) {
                challenge.getHints().add(ChallengeHint.builder().id(UUID.randomUUID().toString()).challenge(challenge)
                        .orderIndex(index++).text(hint.text() == null ? "" : hint.text())
                        .cost(hint.cost() == null ? 0 : Math.max(0, hint.cost())).build());
            }
        }
    }

    private int score(Exam exam, ExamSession session) {
        if (exam.getType() == ExamType.L1_CODING) {
            return answers.findBySessionId(session.getId()).stream()
                    .map(SessionAnswer::getScore).filter(Objects::nonNull).mapToInt(Integer::intValue).sum();
        }
        int solved = flags.findBySessionId(session.getId()).stream()
                .filter(flag -> flag.getCapturedAt() != null)
                .mapToInt(flag -> flag.getChallenge().getPoints()).sum();
        int spent = sessionHints.findBySessionId(session.getId()).stream()
                .mapToInt(hint -> hint.getHint().getCost()).sum();
        return Math.max(0, solved - spent);
    }

    private int maxScore(Exam exam) {
        return exam.getType() == ExamType.L1_CODING
                ? questions.findByExamIdOrderByOrderIndexAsc(exam.getId()).stream().mapToInt(ExamQuestion::getPoints).sum()
                : challenges.findByExamIdOrderByOrderIndexAsc(exam.getId()).stream().mapToInt(Challenge::getPoints).sum();
    }

    private void closeIfExpired(ExamSession session) {
        if (session.getStatus() == SessionStatus.IN_PROGRESS && session.getDeadlineAt() != null
                && !session.getDeadlineAt().isAfter(LocalDateTime.now(ZoneOffset.UTC))) {
            session.setStatus(SessionStatus.COMPLETED);
            session.setEndedAt(session.getDeadlineAt());
            sessions.save(session);
        }
    }

    private Exam owned(AccountPrincipal principal, String examId) {
        Exam exam = exams.findById(examId)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "EXAM_NOT_FOUND", "This exam could not be found."));
        if (!isAdmin(principal) && (exam.getOwner() == null || !exam.getOwner().getId().equals(principal.account().userId()))) {
            throw failure(HttpStatus.FORBIDDEN, "NOT_YOUR_EXAM", "This exam belongs to another teacher.");
        }
        return exam;
    }

    private ExamQuestion question(Exam exam, String questionId) {
        return questions.findById(questionId).filter(item -> item.getExam().getId().equals(exam.getId()))
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "QUESTION_NOT_FOUND", "This question could not be found."));
    }

    private Challenge challenge(Exam exam, String challengeId) {
        return challenges.findById(challengeId).filter(item -> item.getExam().getId().equals(exam.getId()))
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND", "This challenge could not be found."));
    }

    private static boolean isAdmin(AccountPrincipal principal) {
        return "ADMIN".equals(principal.account().role());
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static com.supnum.examplatform.service.AuthFailure failure(HttpStatus status, String code, String message) {
        return new com.supnum.examplatform.service.AuthFailure(status, new ApiError(code, message));
    }

    private static com.supnum.examplatform.service.AuthFailure wrongFormat() {
        return failure(HttpStatus.BAD_REQUEST, "WRONG_EXAM_FORMAT", "This item does not match the exam format.");
    }

    // --------------------------------------------------------------- types

    public record ExamSummary(String id, String title, ExamType type, ExamStatus status, String groupName,
                              LocalDateTime startTime, LocalDateTime endTime, int durationMinutes,
                              int itemCount, int students, int graded, boolean resultsReleased, String ownerName) {
    }

    public record ExamDetail(String id, String title, ExamType type, ExamStatus status, String description,
                             String instructions, int durationMinutes, String groupName, LocalDateTime startTime,
                             LocalDateTime endTime, boolean allowResume, boolean showClassAverage,
                             boolean monitoringEnabled, LocalDateTime publishedAt, LocalDateTime resultsReleasedAt,
                             List<QuestionDto> questions, List<ChallengeDto> challenges,
                             List<String> enrolledStudentIds, List<String> checklist) {
    }

    public record QuestionDto(String id, int orderIndex, String title, String statement, int points,
                              List<String> allowedLanguages, String starterCode, int timeLimitSeconds,
                              List<TestDto> tests) {
    }

    public record TestDto(String id, int orderIndex, String input, String expectedOutput, boolean hidden) {
    }

    public record ChallengeDto(String id, int orderIndex, String title, String description, int points,
                               String category, String difficulty, boolean caseSensitive, int maxAttempts,
                               String labTemplate, Integer labPort, boolean flagSet, List<HintDto> hints) {
    }

    public record HintDto(String id, int orderIndex, String text, int cost) {
    }

    public record ProgressRow(String sessionId, String fullName, String username, SessionStatus status,
                              long submitted, int total, LocalDateTime lastSaveAt, boolean needsAttention,
                              int score, int maxScore, LocalDateTime startedAt, LocalDateTime deadlineAt) {
    }

    public record SubmissionRow(String sessionId, String fullName, String username, SessionStatus status,
                                 int submitted, int graded, int total, int score, int maxScore, LocalDateTime endedAt,
                                 boolean pendingGrading) {
    }

    public record GradeItem(String itemId, String title, int maxScore, String language, String code,
                            Integer score, String feedback, boolean submitted, String category, int attempts) {
    }

    public record SubmissionDetail(String sessionId, String studentId, String fullName, ExamType type,
                                   SessionStatus status, LocalDateTime startedAt, LocalDateTime endedAt,
                                   int score, int maxScore, List<GradeItem> items) {
    }

    public record Stats(int completed, int maxScore, double average, int highest, double passRate,
                        List<Integer> distribution, boolean released) {
    }

    public record ExamDetailsRequest(String title, ExamType type, String description, String instructions,
                                     Integer durationMinutes, LocalDateTime startTime, LocalDateTime endTime) {
    }

    public record QuestionRequest(String title, String statement, Integer points, List<String> allowedLanguages,
                                  String starterCode, Integer timeLimitSeconds, List<TestRequest> tests) {
    }

    public record TestRequest(String input, String expectedOutput, Boolean hidden) {
    }

    public record ChallengeRequest(String title, String description, Integer points, String category,
                                   String difficulty, String flag, Boolean caseSensitive, Integer maxAttempts,
                                   String labTemplate, Integer labPort, List<HintRequest> hints) {
    }

    public record HintRequest(String text, Integer cost) {
    }

    public record ScheduleRequest(LocalDateTime startTime, LocalDateTime endTime, Integer durationMinutes,
                                  String groupName, List<String> studentIds, Boolean allowResume,
                                  Boolean showClassAverage, Boolean monitoringEnabled) {
    }

    public record GradeRequest(List<GradeAnswer> answers) {
    }

    public record GradeAnswer(String questionId, Integer score, String feedback) {
    }
}
