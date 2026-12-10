package com.supnum.examplatform.service;

import com.supnum.examplatform.dto.ApiError;
import com.supnum.examplatform.entity.*;
import com.supnum.examplatform.repository.*;
import com.supnum.examplatform.security.AccountPrincipal;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class StudentExamService {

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
    private final TargetInstanceRepository targets;
    private final VpnPeerRepository vpnPeers;
    private final AgentEventRepository events;
    private final UserRepository users;

    // ---------------------------------------------------------------- list

    @Transactional
    public List<ExamSummary> list(AccountPrincipal principal) {
        String studentId = principal.account().userId();
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        List<Exam> published = exams.findAllByOrderByStartTimeDesc().stream()
                .filter(exam -> exam.getStatus() == ExamStatus.PUBLISHED)
                .filter(exam -> eligible(exam, studentId))
                .toList();
        List<ExamSummary> result = new ArrayList<>();
        for (Exam exam : published) {
            ExamSession session = sessions.findByExamIdAndStudentId(exam.getId(), studentId).orElse(null);
            if (session != null) closeIfExpired(session);
            result.add(summary(exam, session, now));
        }
        return result;
    }

    @Transactional
    public ExamDetail detail(AccountPrincipal principal, String examId) {
        Exam exam = publishedEligible(principal, examId);
        ExamSession session = sessions.findByExamIdAndStudentId(examId, principal.account().userId()).orElse(null);
        int count = exam.getType() == ExamType.L1_CODING
                ? (int) questions.countByExamId(examId) : (int) challenges.countByExamId(examId);
        int points = maxScore(exam);
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        String status;
        if (session != null && session.getStatus() == SessionStatus.IN_PROGRESS) status = "IN_PROGRESS";
        else if (exam.getResultsReleasedAt() != null && session != null && session.getStatus() == SessionStatus.COMPLETED) status = "RESULT";
        else if (session != null && session.getStatus() == SessionStatus.COMPLETED) status = "SUBMITTED";
        else if (now.isBefore(exam.getStartTime())) status = "UPCOMING";
        else if (now.isAfter(exam.getEndTime())) status = "MISSED";
        else status = "OPEN";
        return new ExamDetail(exam.getId(), exam.getTitle(), exam.getType(), exam.getDescription(), exam.getInstructions(),
                exam.getDurationMinutes(), exam.getStartTime(), exam.getEndTime(), count, points,
                exam.isAllowResume(), session != null && session.getStatus() == SessionStatus.IN_PROGRESS,
                session != null && session.getStatus() == SessionStatus.COMPLETED,
                session != null && session.getStatus() == SessionStatus.IN_PROGRESS && session.getStartedAt() != null,
                status, session == null ? null : session.getId());
    }

    // --------------------------------------------------------------- start

    @Transactional
    public StartResult start(AccountPrincipal principal, String examId) {
        Exam exam = publishedEligible(principal, examId);
        String studentId = principal.account().userId();
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        if (now.isBefore(exam.getStartTime())) {
            throw failure(HttpStatus.CONFLICT, "EXAM_NOT_OPEN", "This exam has not opened yet.");
        }
        if (now.isAfter(exam.getEndTime())) {
            throw failure(HttpStatus.CONFLICT, "EXAM_CLOSED", "This exam has closed.");
        }
        ExamSession session = sessions.findByExamIdAndStudentId(examId, studentId).orElse(null);
        if (session != null) {
            closeIfExpired(session);
            if (session.getStatus() == SessionStatus.COMPLETED) {
                throw failure(HttpStatus.CONFLICT, "EXAM_ALREADY_FINISHED", "You have already finished this exam.");
            }
            if (!exam.isAllowResume()) {
                throw failure(HttpStatus.CONFLICT, "RESUME_NOT_ALLOWED", "Resuming is not allowed for this exam.");
            }
        } else {
            session = ExamSession.builder().id(UUID.randomUUID().toString()).exam(exam)
                    .student(principalStudent(studentId)).token(UUID.randomUUID().toString().replace("-", ""))
                    .status(SessionStatus.IN_PROGRESS).startedAt(now).build();
            LocalDateTime byDuration = now.plusMinutes(exam.getDurationMinutes());
            session.setDeadlineAt(byDuration.isBefore(exam.getEndTime()) ? byDuration : exam.getEndTime());
            sessions.saveAndFlush(session);
            if (exam.getType() == ExamType.L2_CTF) provisionLab(exam, session);
        }
        return new StartResult(session.getId(), exam.getType(), exam.getTitle(), session.getDeadlineAt(),
                remainingSeconds(session), now);
    }

    // ------------------------------------------------------------- session

    @Transactional
    public SessionView session(AccountPrincipal principal, String sessionId) {
        ExamSession session = ownedSession(principal, sessionId);
        Exam exam = session.getExam();
        closeIfExpired(session);
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        List<AnswerView> answerViews = new ArrayList<>();
        List<QuestionView> questionViews = new ArrayList<>();
        if (exam.getType() == ExamType.L1_CODING) {
            Map<String, SessionAnswer> saved = answers.findBySessionId(sessionId).stream()
                    .collect(Collectors.toMap(answer -> answer.getQuestion().getId(), answer -> answer, (a, b) -> a));
            for (ExamQuestion question : questions.findByExamIdOrderByOrderIndexAsc(exam.getId())) {
                SessionAnswer answer = saved.get(question.getId());
                List<TestView> visibleTests = question.getTests().stream()
                        .filter(test -> !test.isHidden())
                        .sorted(Comparator.comparingInt(QuestionTest::getOrderIndex))
                        .map(test -> new TestView(test.getId(), test.getInputText(), test.getExpectedOutput())).toList();
                questionViews.add(new QuestionView(question.getId(), question.getOrderIndex(), question.getTitle(),
                        question.getStatement(), question.getPoints(),
                        Arrays.stream(question.getAllowedLanguages().split(",")).map(String::trim)
                                .filter(value -> !value.isEmpty()).toList(),
                        question.getStarterCode(), question.getTimeLimitSeconds(), visibleTests));
                answerViews.add(new AnswerView(question.getId(), answer == null ? null : answer.getLanguage(),
                        answer == null ? null : answer.getCode(), answer == null ? null : answer.getSavedAt(),
                        answer != null && answer.getSubmittedAt() != null));
            }
        }
        List<ChallengeView> challengeViews = new ArrayList<>();
        if (exam.getType() == ExamType.L2_CTF) {
            Map<String, FlagInstance> solved = flags.findBySessionId(sessionId).stream()
                    .collect(Collectors.toMap(flag -> flag.getChallenge().getId(), flag -> flag, (a, b) -> a));
            Set<String> revealed = sessionHints.findBySessionId(sessionId).stream()
                    .map(hint -> hint.getHint().getId()).collect(Collectors.toSet());
            for (Challenge challenge : challenges.findByExamIdOrderByOrderIndexAsc(exam.getId())) {
                FlagInstance instance = solved.get(challenge.getId());
                long used = instance == null ? 0 : submissions.countByFlagInstanceId(instance.getId());
                List<HintView> hintViews = hints.findByChallengeIdOrderByOrderIndexAsc(challenge.getId()).stream()
                        .map(hint -> new HintView(hint.getId(), hint.getCost(), revealed.contains(hint.getId()),
                                revealed.contains(hint.getId()) ? hint.getText() : null)).toList();
                challengeViews.add(new ChallengeView(challenge.getId(), challenge.getOrderIndex(), challenge.getTitle(),
                        challenge.getDescription(), challenge.getPoints(), challenge.getCategory(), challenge.getDifficulty(),
                        instance != null && instance.getCapturedAt() != null, (int) used,
                        Math.max(0, challenge.getMaxAttempts() - (int) used), hintViews));
            }
        }
        return new SessionView(sessionId, exam.getId(), exam.getTitle(), exam.getType(), exam.getInstructions(),
                session.getStatus(), session.getStartedAt(), session.getDeadlineAt(), now, remainingSeconds(session),
                exam.isAllowResume(), score(exam, session), maxScore(exam), questionViews, answerViews, challengeViews,
                exam.getType() == ExamType.L2_CTF ? lab(sessionId) : null);
    }

    @Transactional
    public SaveResult saveAnswer(AccountPrincipal principal, String sessionId, String questionId, AnswerRequest request) {
        ExamSession session = ownedSession(principal, sessionId);
        requireActive(session);
        if (session.getExam().getType() != ExamType.L1_CODING) throw wrongFormat();
        ExamQuestion question = questions.findById(questionId)
                .filter(item -> item.getExam().getId().equals(session.getExam().getId()))
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "QUESTION_NOT_FOUND", "This question could not be found."));
        SessionAnswer answer = answers.findBySessionIdAndQuestionId(sessionId, questionId)
                .orElseGet(() -> SessionAnswer.builder().id(UUID.randomUUID().toString()).session(session).question(question).build());
        if (answer.getSubmittedAt() != null) {
            throw failure(HttpStatus.CONFLICT, "ANSWER_LOCKED", "This answer has already been submitted.");
        }
        if (request.code() != null) answer.setCode(request.code());
        if (request.language() != null) answer.setLanguage(request.language().toUpperCase());
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        answer.setSavedAt(now);
        session.setLastSaveAt(now);
        answers.save(answer);
        sessions.save(session);
        return new SaveResult(answer.getId(), answer.getSavedAt(), remainingSeconds(session));
    }

    @Transactional
    public SavedAnswer submitAnswer(AccountPrincipal principal, String sessionId, String questionId) {
        ExamSession session = ownedSession(principal, sessionId);
        requireActive(session);
        SessionAnswer answer = answers.findBySessionIdAndQuestionId(sessionId, questionId)
                .orElseThrow(() -> failure(HttpStatus.BAD_REQUEST, "NOTHING_TO_SUBMIT", "Write an answer before submitting it."));
        if (answer.getSubmittedAt() == null) {
            answer.setSubmittedAt(LocalDateTime.now(ZoneOffset.UTC));
            if (answer.getSavedAt() == null) answer.setSavedAt(answer.getSubmittedAt());
            answers.save(answer);
            session.setLastSaveAt(answer.getSubmittedAt());
            sessions.save(session);
        }
        return new SavedAnswer(questionId, true, answer.getSubmittedAt());
    }

    // --------------------------------------------------------------- flags

    @Transactional
    public FlagResult flag(AccountPrincipal principal, String sessionId, String challengeId, FlagRequest request) {
        ExamSession session = ownedSession(principal, sessionId);
        requireActive(session);
        if (session.getExam().getType() != ExamType.L2_CTF) throw wrongFormat();
        Challenge challenge = challenges.findById(challengeId)
                .filter(item -> item.getExam().getId().equals(session.getExam().getId()))
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "CHALLENGE_NOT_FOUND", "This challenge could not be found."));
        FlagInstance instance = flags.findByChallengeIdAndSessionId(challengeId, sessionId)
                .orElseGet(() -> flags.save(FlagInstance.builder().id(UUID.randomUUID().toString())
                        .challenge(challenge).session(session).flagValueHash(challenge.getFlagHash()).build()));
        if (instance.getCapturedAt() != null) {
            return new FlagResult(true, 0, "You already captured this flag.", score(session.getExam(), session));
        }
        long used = submissions.countByFlagInstanceId(instance.getId());
        if (used >= challenge.getMaxAttempts()) {
            throw failure(HttpStatus.TOO_MANY_REQUESTS, "ATTEMPTS_EXHAUSTED", "No attempts left for this challenge.");
        }
        String value = request.flag() == null ? "" : request.flag().strip();
        boolean correct = Flags.matches(challenge.getFlagSalt(), challenge.getFlagHash(), value, challenge.isCaseSensitive());
        submissions.save(Submission.builder().id(UUID.randomUUID().toString()).session(session).flagInstance(instance)
                .submittedValue(value.length() > 255 ? value.substring(0, 255) : value)
                .isCorrect(correct).submittedAt(LocalDateTime.now(ZoneOffset.UTC)).build());
        if (correct) {
            instance.setCapturedAt(LocalDateTime.now(ZoneOffset.UTC));
            flags.save(instance);
        }
        session.setLastSaveAt(LocalDateTime.now(ZoneOffset.UTC));
        sessions.save(session);
        int attemptsLeft = Math.max(0, challenge.getMaxAttempts() - (int) used - 1);
        return new FlagResult(correct, attemptsLeft,
                correct ? "Correct flag. Points added." : "Not the right flag. Check the format and try again.",
                score(session.getExam(), session));
    }

    @Transactional
    public HintResult revealHint(AccountPrincipal principal, String sessionId, String hintId) {
        ExamSession session = ownedSession(principal, sessionId);
        requireActive(session);
        ChallengeHint hint = hints.findById(hintId).orElseThrow(() ->
                failure(HttpStatus.NOT_FOUND, "HINT_NOT_FOUND", "This hint could not be found."));
        if (!hint.getChallenge().getExam().getId().equals(session.getExam().getId())) {
            throw failure(HttpStatus.FORBIDDEN, "HINT_NOT_IN_EXAM", "This hint belongs to another exam.");
        }
        Optional<SessionHint> existing = sessionHints.findBySessionIdAndHintId(sessionId, hintId);
        if (existing.isEmpty()) {
            sessionHints.save(SessionHint.builder().id(UUID.randomUUID().toString()).session(session).hint(hint)
                    .revealedAt(LocalDateTime.now(ZoneOffset.UTC)).build());
        }
        return new HintResult(hint.getId(), hint.getText(), hint.getCost(), score(session.getExam(), session));
    }

    @Transactional
    public LabView lab(String sessionId) {
        List<LabTarget> labTargets = targets.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparing(target -> target.getChallenge().getOrderIndex()))
                .map(target -> new LabTarget(target.getChallenge().getId(), target.getChallenge().getTitle(),
                        target.getIpAddress(), target.getStatus().name())).toList();
        VpnPeer peer = vpnPeers.findBySessionId(sessionId).orElse(null);
        VpnView vpn = peer == null ? null : new VpnView(peer.getAssignedIp(), peer.getAllowedIps(), peer.getPublicKey());
        return new LabView(labTargets, vpn, true);
    }

    @Transactional
    public LabView resetLab(AccountPrincipal principal, String sessionId) {
        ExamSession session = ownedSession(principal, sessionId);
        requireActive(session);
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        List<TargetInstance> instances = targets.findBySessionId(sessionId);
        for (TargetInstance instance : instances) {
            instance.setStatus(TargetStatus.RUNNING);
            instance.setIpAddress(nextIp(instance.getChallenge().getOrderIndex(), sessionId));
            targets.save(instance);
        }
        VpnPeer peer = vpnPeers.findBySessionId(sessionId).orElse(null);
        if (peer != null) {
            peer.setPublicKey("stub-" + UUID.randomUUID());
            peer.setAssignedIp(assignedIp(sessionId));
            vpnPeers.save(peer);
        }
        session.setLastSaveAt(now);
        sessions.save(session);
        return lab(sessionId);
    }

    // -------------------------------------------------------------- finish

    @Transactional
    public Receipt finish(AccountPrincipal principal, String sessionId) {
        ExamSession session = ownedSession(principal, sessionId);
        closeIfExpired(session);
        if (session.getStatus() == SessionStatus.IN_PROGRESS) {
            session.setStatus(SessionStatus.COMPLETED);
            session.setEndedAt(LocalDateTime.now(ZoneOffset.UTC));
            sessions.save(session);
        }
        Exam exam = session.getExam();
        int answered = (int) answers.findBySessionId(sessionId).stream()
                .filter(answer -> answer.getSubmittedAt() != null || (answer.getCode() != null && !answer.getCode().isBlank())).count();
        int solved = (int) flags.findBySessionId(sessionId).stream().filter(flag -> flag.getCapturedAt() != null).count();
        int total = exam.getType() == ExamType.L1_CODING
                ? (int) questions.countByExamId(exam.getId()) : (int) challenges.countByExamId(exam.getId());
        return new Receipt(sessionId, exam.getId(), exam.getTitle(), session.getStatus(), session.getEndedAt(),
                exam.getType() == ExamType.L1_CODING ? answered : solved, total, score(exam, session), maxScore(exam),
                exam.getResultsReleasedAt() != null);
    }

    // ------------------------------------------------------------- results

    @Transactional
    public List<ResultSummary> results(AccountPrincipal principal) {
        List<ResultSummary> result = new ArrayList<>();
        for (ExamSession session : sessions.findByStudentId(principal.account().userId())) {
            Exam exam = session.getExam();
            if (exam.getResultsReleasedAt() == null || session.getStatus() != SessionStatus.COMPLETED) continue;
            result.add(new ResultSummary(exam.getId(), exam.getTitle(), exam.getType(), exam.getResultsReleasedAt(),
                    score(exam, session), maxScore(exam), exam.getType() == ExamType.L1_CODING && !fullyGraded(exam, session)));
        }
        result.sort(Comparator.comparing(ResultSummary::releasedAt).reversed());
        return result;
    }

    @Transactional
    public ResultDetail result(AccountPrincipal principal, String examId) {
        Exam exam = exams.findById(examId)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "EXAM_NOT_FOUND", "This exam could not be found."));
        ExamSession session = sessions.findByExamIdAndStudentId(examId, principal.account().userId())
                .orElseThrow(() -> failure(HttpStatus.FORBIDDEN, "NO_RESULT", "You have no result for this exam."));
        if (exam.getResultsReleasedAt() == null) {
            throw failure(HttpStatus.FORBIDDEN, "RESULTS_PENDING", "Results for this exam have not been released yet.");
        }
        List<ResultItem> items = new ArrayList<>();
        if (exam.getType() == ExamType.L1_CODING) {
            for (ExamQuestion question : questions.findByExamIdOrderByOrderIndexAsc(examId)) {
                SessionAnswer answer = answers.findBySessionIdAndQuestionId(session.getId(), question.getId()).orElse(null);
                items.add(new ResultItem(question.getTitle(), question.getPoints(),
                        answer == null ? 0 : answer.getScore() == null ? 0 : answer.getScore(),
                        answer == null ? null : answer.getFeedback(), answer == null ? null : answer.getLanguage()));
            }
        } else {
            Map<String, FlagInstance> solved = flags.findBySessionId(session.getId()).stream()
                    .collect(Collectors.toMap(flag -> flag.getChallenge().getId(), flag -> flag, (a, b) -> a));
            for (Challenge challenge : challenges.findByExamIdOrderByOrderIndexAsc(examId)) {
                boolean captured = solved.containsKey(challenge.getId()) && solved.get(challenge.getId()).getCapturedAt() != null;
                items.add(new ResultItem(challenge.getTitle(), challenge.getPoints(), captured ? challenge.getPoints() : 0,
                        null, challenge.getCategory()));
            }
        }
        Double average = null;
        if (exam.isShowClassAverage()) {
            List<ExamSession> completed = sessions.findByExamId(examId).stream()
                    .filter(item -> item.getStatus() == SessionStatus.COMPLETED).toList();
            average = completed.stream().mapToInt(item -> score(exam, item)).average().orElse(0);
            average = Math.round(average * 10) / 10.0;
        }
        int score = score(exam, session);
        int max = maxScore(exam);
        boolean passed = max > 0 && score * 100 >= max * 50;
        return new ResultDetail(exam.getId(), exam.getTitle(), exam.getType(), exam.getResultsReleasedAt(),
                score, max, passed, average, fullyGraded(exam, session), items);
    }

    // ------------------------------------------------------------- events

    @Transactional
    public void event(AccountPrincipal principal, String sessionId, EventRequest request) {
        ExamSession session = ownedSession(principal, sessionId);
        if (!session.getExam().isMonitoringEnabled()) {
            throw failure(HttpStatus.CONFLICT, "MONITORING_DISABLED", "Monitoring is not enabled for this exam.");
        }
        AgentEventType type;
        try {
            type = AgentEventType.valueOf(request.type() == null ? "HEARTBEAT" : request.type().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException exception) {
            type = AgentEventType.HEARTBEAT;
        }
        events.save(AgentEvent.builder().id(UUID.randomUUID().toString()).session(session).type(type)
                .details(request.details()).timestamp(LocalDateTime.now(ZoneOffset.UTC)).build());
    }

    // ------------------------------------------------------------ helpers

    private ExamSummary summary(Exam exam, ExamSession session, LocalDateTime now) {
        String status;
        if (session != null && session.getStatus() == SessionStatus.IN_PROGRESS) status = "IN_PROGRESS";
        else if (exam.getResultsReleasedAt() != null && session != null && session.getStatus() == SessionStatus.COMPLETED) status = "RESULT";
        else if (session != null && session.getStatus() == SessionStatus.COMPLETED) status = "SUBMITTED";
        else if (now.isBefore(exam.getStartTime())) status = "UPCOMING";
        else if (now.isAfter(exam.getEndTime())) status = "MISSED";
        else status = "OPEN";
        int count = exam.getType() == ExamType.L1_CODING
                ? (int) questions.countByExamId(exam.getId()) : (int) challenges.countByExamId(exam.getId());
        return new ExamSummary(exam.getId(), exam.getTitle(), exam.getType(), status, exam.getStartTime(), exam.getEndTime(),
                exam.getDurationMinutes(), count, maxScore(exam), session != null ? remainingSeconds(session) : 0);
    }

    private Exam publishedEligible(AccountPrincipal principal, String examId) {
        Exam exam = exams.findById(examId)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "EXAM_NOT_FOUND", "This exam could not be found."));
        if (exam.getStatus() != ExamStatus.PUBLISHED) {
            throw failure(HttpStatus.FORBIDDEN, "EXAM_NOT_PUBLISHED", "This exam is not open yet.");
        }
        if (!eligible(exam, principal.account().userId())) {
            throw failure(HttpStatus.FORBIDDEN, "NOT_ENROLLED", "You are not enrolled in this exam.");
        }
        return exam;
    }

    private boolean eligible(Exam exam, String studentId) {
        if (enrollments.findByExamIdAndStudentId(exam.getId(), studentId).isPresent()) return true;
        if (exam.getGroupName() == null || exam.getGroupName().isBlank()) return true;
        return users.findById(studentId)
                .map(User::getGroupName)
                .map(group -> exam.getGroupName().equalsIgnoreCase(group))
                .orElse(false);
    }

    private ExamSession ownedSession(AccountPrincipal principal, String sessionId) {
        ExamSession session = sessions.findById(sessionId)
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "SESSION_NOT_FOUND", "This exam session could not be found."));
        if (!session.getStudent().getId().equals(principal.account().userId())) {
            throw failure(HttpStatus.FORBIDDEN, "NOT_YOUR_SESSION", "This exam session belongs to another student.");
        }
        return session;
    }

    private User principalStudent(String studentId) {
        return users.getReferenceById(studentId);
    }

    private void requireActive(ExamSession session) {
        closeIfExpired(session);
        if (session.getStatus() != SessionStatus.IN_PROGRESS) {
            throw failure(HttpStatus.CONFLICT, "SESSION_ENDED", "The exam session has ended. Your saved work was submitted.");
        }
        if (session.getDeadlineAt() != null && !session.getDeadlineAt().isAfter(LocalDateTime.now(ZoneOffset.UTC))) {
            throw failure(HttpStatus.CONFLICT, "SESSION_ENDED", "The exam session has ended. Your saved work was submitted.");
        }
    }

    private void closeIfExpired(ExamSession session) {
        if (session.getStatus() == SessionStatus.IN_PROGRESS && session.getDeadlineAt() != null
                && !session.getDeadlineAt().isAfter(LocalDateTime.now(ZoneOffset.UTC))) {
            session.setStatus(SessionStatus.COMPLETED);
            session.setEndedAt(session.getDeadlineAt());
            sessions.save(session);
        }
    }

    private void provisionLab(Exam exam, ExamSession session) {
        for (Challenge challenge : challenges.findByExamIdOrderByOrderIndexAsc(exam.getId())) {
            targets.save(TargetInstance.builder().id(UUID.randomUUID().toString()).challenge(challenge).session(session)
                    .ipAddress(nextIp(challenge.getOrderIndex(), session.getId())).status(TargetStatus.RUNNING).build());
            flags.save(FlagInstance.builder().id(UUID.randomUUID().toString()).challenge(challenge).session(session)
                    .flagValueHash(challenge.getFlagHash()).build());
        }
        vpnPeers.save(VpnPeer.builder().id(UUID.randomUUID().toString()).session(session)
                .publicKey("stub-" + UUID.randomUUID()).allowedIps("10.13.0.0/16").assignedIp(assignedIp(session.getId())).build());
    }

    private static String nextIp(int index, String sessionId) {
        int box = Math.abs(sessionId.hashCode() % 200) + 2;
        return "10.13." + box + "." + (10 + index);
    }

    private static String assignedIp(String sessionId) {
        int box = Math.abs(sessionId.hashCode() % 200) + 2;
        return "10.13." + box + ".2";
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

    private boolean fullyGraded(Exam exam, ExamSession session) {
        if (exam.getType() != ExamType.L1_CODING) return true;
        List<SessionAnswer> list = answers.findBySessionId(session.getId());
        return list.stream().filter(answer -> answer.getSubmittedAt() != null).allMatch(answer -> answer.getScore() != null);
    }

    private int remainingSeconds(ExamSession session) {
        if (session.getDeadlineAt() == null) return 0;
        long seconds = Duration.between(LocalDateTime.now(ZoneOffset.UTC), session.getDeadlineAt()).getSeconds();
        return (int) Math.max(0, seconds);
    }

    private static AuthFailure failure(HttpStatus status, String code, String message) {
        return new AuthFailure(status, new ApiError(code, message));
    }

    private static AuthFailure wrongFormat() {
        return failure(HttpStatus.BAD_REQUEST, "WRONG_EXAM_FORMAT", "This item does not match the exam format.");
    }

    // --------------------------------------------------------------- types

    public record ExamSummary(String id, String title, ExamType type, String status, LocalDateTime startTime,
                              LocalDateTime endTime, int durationMinutes, int itemCount, int maxScore,
                              int remainingSeconds) {
    }

    public record ExamDetail(String id, String title, ExamType type, String description, String instructions,
                             int durationMinutes, LocalDateTime startTime, LocalDateTime endTime, int itemCount,
                             int maxScore, boolean allowResume, boolean inProgress, boolean submitted, boolean started,
                             String status, String sessionId) {
    }

    public record StartResult(String sessionId, ExamType type, String title, LocalDateTime deadlineAt,
                              int remainingSeconds, LocalDateTime serverTime) {
    }

    public record TestView(String id, String input, String expectedOutput) {
    }

    public record QuestionView(String id, int orderIndex, String title, String statement, int points,
                               List<String> allowedLanguages, String starterCode, int timeLimitSeconds,
                               List<TestView> visibleTests) {
    }

    public record AnswerView(String questionId, String language, String code, LocalDateTime savedAt, boolean submitted) {
    }

    public record HintView(String id, int cost, boolean revealed, String text) {
    }

    public record ChallengeView(String id, int orderIndex, String title, String description, int points,
                                String category, String difficulty, boolean solved, int attemptsUsed,
                                int attemptsLeft, List<HintView> hints) {
    }

    public record LabTarget(String challengeId, String title, String ipAddress, String status) {
    }

    public record VpnView(String assignedIp, String allowedIps, String publicKey) {
    }

    public record LabView(List<LabTarget> targets, VpnView vpn, boolean simulated) {
    }

    public record SessionView(String sessionId, String examId, String title, ExamType type, String instructions,
                              SessionStatus status, LocalDateTime startedAt, LocalDateTime deadlineAt,
                              LocalDateTime serverTime, int remainingSeconds, boolean allowResume,
                              int score, int maxScore, List<QuestionView> questions, List<AnswerView> answers,
                              List<ChallengeView> challenges, LabView lab) {
    }

    public record SaveResult(String answerId, LocalDateTime savedAt, int remainingSeconds) {
    }

    public record SavedAnswer(String questionId, boolean submitted, LocalDateTime submittedAt) {
    }

    public record FlagResult(boolean correct, int attemptsLeft, String message, int score) {
    }

    public record HintResult(String hintId, String text, int cost, int score) {
    }

    public record Receipt(String sessionId, String examId, String title, SessionStatus status,
                          LocalDateTime submittedAt, int answered, int total, int score, int maxScore,
                          boolean resultsReleased) {
    }

    public record ResultSummary(String examId, String title, ExamType type, LocalDateTime releasedAt,
                                int score, int maxScore, boolean pendingGrading) {
    }

    public record ResultItem(String title, int maxScore, int score, String feedback, String category) {
    }

    public record ResultDetail(String examId, String title, ExamType type, LocalDateTime releasedAt,
                               int score, int maxScore, boolean passed, Double classAverage, boolean fullyGraded,
                               List<ResultItem> items) {
    }

    public record AnswerRequest(String code, String language) {
    }

    public record FlagRequest(String flag) {
    }

    public record EventRequest(String type, String details) {
    }
}
