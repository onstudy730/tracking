package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.FlagInstance;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface FlagInstanceRepository extends JpaRepository<FlagInstance, String> {

    List<FlagInstance> findBySessionId(String sessionId);

    Optional<FlagInstance> findByChallengeIdAndSessionId(String challengeId, String sessionId);

    long countBySessionId(String sessionId);
}
