package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.ChallengeHint;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ChallengeHintRepository extends JpaRepository<ChallengeHint, String> {

    List<ChallengeHint> findByChallengeIdOrderByOrderIndexAsc(String challengeId);
}
