package com.supnum.examplatform.service;

import java.util.List;

/** Thrown when a teacher tries to publish an exam that fails its readiness checklist. */
public class ExamValidationFailure extends RuntimeException {

    private final List<String> problems;

    public ExamValidationFailure(List<String> problems) {
        super("The exam is not ready to publish.");
        this.problems = List.copyOf(problems);
    }

    public List<String> problems() {
        return problems;
    }
}
