package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.Submission;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface SubmissionRepository extends JpaRepository<Submission, String> {

    List<Submission> findBySessionIdOrderBySubmittedAtDesc(String sessionId);

    @Query("SELECT COUNT(DISTINCT s.flagInstance.id) FROM Submission s " +
           "WHERE s.session.id = :sessionId AND s.isCorrect = true AND s.flagInstance IS NOT NULL")
    long countCorrectBySessionId(@Param("sessionId") String sessionId);

    @Query("SELECT COUNT(DISTINCT s.flagInstance.id) FROM Submission s " +
           "WHERE s.session.id = :sessionId AND s.isCorrect = true AND s.flagInstance.id = :flagInstanceId")
    long countCorrectForFlagInstance(@Param("sessionId") String sessionId,
                                     @Param("flagInstanceId") String flagInstanceId);

    long countByFlagInstanceId(String flagInstanceId);

    List<Submission> findByFlagInstanceIdOrderBySubmittedAtDesc(String flagInstanceId);
}
