package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.TargetInstance;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface TargetInstanceRepository extends JpaRepository<TargetInstance, String> {

    List<TargetInstance> findBySessionId(String sessionId);

    Optional<TargetInstance> findByChallengeIdAndSessionId(String challengeId, String sessionId);
}
