package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.SessionHint;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SessionHintRepository extends JpaRepository<SessionHint, String> {

    List<SessionHint> findBySessionId(String sessionId);

    Optional<SessionHint> findBySessionIdAndHintId(String sessionId, String hintId);
}
