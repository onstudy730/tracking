package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.ExamEnrollment;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ExamEnrollmentRepository extends JpaRepository<ExamEnrollment, String> {

    List<ExamEnrollment> findByExamId(String examId);

    Optional<ExamEnrollment> findByExamIdAndStudentId(String examId, String studentId);

    void deleteByExamIdAndStudentId(String examId, String studentId);
}
