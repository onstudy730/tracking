package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.ExamQuestion;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ExamQuestionRepository extends JpaRepository<ExamQuestion, String> {

    List<ExamQuestion> findByExamIdOrderByOrderIndexAsc(String examId);

    long countByExamId(String examId);
}
