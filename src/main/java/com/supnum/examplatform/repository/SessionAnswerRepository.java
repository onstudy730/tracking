package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.SessionAnswer;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SessionAnswerRepository extends JpaRepository<SessionAnswer, String> {

    List<SessionAnswer> findBySessionId(String sessionId);

    Optional<SessionAnswer> findBySessionIdAndQuestionId(String sessionId, String questionId);
}
