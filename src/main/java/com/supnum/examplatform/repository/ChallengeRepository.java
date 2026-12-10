package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.Challenge;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ChallengeRepository extends JpaRepository<Challenge, String> {

    List<Challenge> findByExamIdOrderByOrderIndexAsc(String examId);

    long countByExamId(String examId);
}
