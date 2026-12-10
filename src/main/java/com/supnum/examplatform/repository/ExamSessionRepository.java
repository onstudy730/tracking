package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.ExamSession;
import com.supnum.examplatform.entity.SessionStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface ExamSessionRepository extends JpaRepository<ExamSession, String> {

    Optional<ExamSession> findByToken(String token);

    List<ExamSession> findByExamId(String examId);

    List<ExamSession> findByStudentId(String studentId);

    Optional<ExamSession> findByExamIdAndStudentId(String examId, String studentId);

    List<ExamSession> findByExamIdAndStatus(String examId, SessionStatus status);

    List<ExamSession> findByExamIdAndStatusIn(String examId, List<SessionStatus> statuses);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from ExamSession s where s.id = :id")
    Optional<ExamSession> findForUpdate(String id);
}
