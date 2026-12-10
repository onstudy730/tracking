package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.Exam;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface ExamRepository extends JpaRepository<Exam, String> {

    List<Exam> findAllByOrderByStartTimeDesc();

    List<Exam> findByOwnerIdOrderByStartTimeDesc(String ownerId);

    Optional<Exam> findByIdAndOwnerId(String id, String ownerId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from Exam e where e.id = :id")
    Optional<Exam> findForUpdate(String id);
}
