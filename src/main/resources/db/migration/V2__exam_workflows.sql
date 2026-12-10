-- Additive workflow model for the first complete release.
-- Existing tables keep their legacy columns; new columns are nullable or defaulted.

ALTER TABLE `user`
    ADD COLUMN `group_name` VARCHAR(64) NULL;

ALTER TABLE `exam`
    ADD COLUMN `owner_id` CHAR(36) NULL,
    ADD COLUMN `status` VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN `duration_minutes` INT NOT NULL DEFAULT 60,
    ADD COLUMN `group_name` VARCHAR(64) NULL,
    ADD COLUMN `instructions` TEXT NULL,
    ADD COLUMN `allow_resume` BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN `show_class_average` BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN `monitoring_enabled` BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN `published_at` DATETIME(6) NULL,
    ADD COLUMN `results_released_at` DATETIME(6) NULL,
    ADD INDEX `idx_exam_owner` (`owner_id`),
    ADD INDEX `idx_exam_status` (`status`),
    ADD CONSTRAINT `fk_exam_owner` FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE SET NULL;

ALTER TABLE `exam_session`
    ADD COLUMN `deadline_at` DATETIME(6) NULL,
    ADD COLUMN `last_save_at` DATETIME(6) NULL;

ALTER TABLE `challenge`
    ADD COLUMN `points` INT NOT NULL DEFAULT 100,
    ADD COLUMN `category` VARCHAR(64) NULL,
    ADD COLUMN `difficulty` VARCHAR(16) NULL,
    ADD COLUMN `flag_hash` VARCHAR(255) NULL,
    ADD COLUMN `flag_salt` VARCHAR(64) NULL,
    ADD COLUMN `case_sensitive` BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN `max_attempts` INT NOT NULL DEFAULT 10,
    ADD COLUMN `lab_template` VARCHAR(64) NULL,
    ADD COLUMN `lab_port` INT NULL;

CREATE TABLE `exam_question` (
    `id`                 CHAR(36)     NOT NULL,
    `exam_id`            CHAR(36)     NOT NULL,
    `order_index`        INT          NOT NULL DEFAULT 0,
    `title`              VARCHAR(200) NOT NULL,
    `statement`          TEXT         NOT NULL,
    `points`             INT          NOT NULL DEFAULT 10,
    `allowed_languages`  VARCHAR(64)  NOT NULL DEFAULT 'JAVA,PHP',
    `starter_code`       TEXT         NULL,
    `time_limit_seconds` INT          NOT NULL DEFAULT 2,
    `created_at`         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_question_exam` (`exam_id`, `order_index`),
    CONSTRAINT `fk_question_exam` FOREIGN KEY (`exam_id`) REFERENCES `exam` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `question_test` (
    `id`              CHAR(36)  NOT NULL,
    `question_id`     CHAR(36)  NOT NULL,
    `order_index`     INT       NOT NULL DEFAULT 0,
    `input_text`      TEXT      NULL,
    `expected_output` TEXT      NULL,
    `hidden`          BOOLEAN   NOT NULL DEFAULT FALSE,
    `created_at`      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_test_question` (`question_id`, `order_index`),
    CONSTRAINT `fk_test_question` FOREIGN KEY (`question_id`) REFERENCES `exam_question` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `session_answer` (
    `id`           CHAR(36)  NOT NULL,
    `session_id`   CHAR(36)  NOT NULL,
    `question_id`  CHAR(36)  NOT NULL,
    `language`     VARCHAR(16) NULL,
    `code`         MEDIUMTEXT NULL,
    `saved_at`     DATETIME(6) NULL,
    `submitted_at` DATETIME(6) NULL,
    `score`        INT       NULL,
    `feedback`     TEXT      NULL,
    `graded_at`    DATETIME(6) NULL,
    `created_at`   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_answer_session_question` (`session_id`, `question_id`),
    INDEX `idx_answer_question` (`question_id`),
    CONSTRAINT `fk_answer_session` FOREIGN KEY (`session_id`) REFERENCES `exam_session` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_answer_question` FOREIGN KEY (`question_id`) REFERENCES `exam_question` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `challenge_hint` (
    `id`           CHAR(36)  NOT NULL,
    `challenge_id` CHAR(36)  NOT NULL,
    `order_index`  INT       NOT NULL DEFAULT 0,
    `text`         TEXT      NOT NULL,
    `cost`         INT       NOT NULL DEFAULT 0,
    `created_at`   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_hint_challenge` (`challenge_id`, `order_index`),
    CONSTRAINT `fk_hint_challenge` FOREIGN KEY (`challenge_id`) REFERENCES `challenge` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `session_hint` (
    `id`          CHAR(36)  NOT NULL,
    `session_id`  CHAR(36)  NOT NULL,
    `hint_id`     CHAR(36)  NOT NULL,
    `revealed_at` DATETIME(6) NOT NULL,
    `created_at`  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_session_hint` (`session_id`, `hint_id`),
    CONSTRAINT `fk_session_hint_session` FOREIGN KEY (`session_id`) REFERENCES `exam_session` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_session_hint_hint` FOREIGN KEY (`hint_id`) REFERENCES `challenge_hint` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `exam_enrollment` (
    `id`         CHAR(36)  NOT NULL,
    `exam_id`    CHAR(36)  NOT NULL,
    `student_id` CHAR(36)  NOT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_enrollment_exam_student` (`exam_id`, `student_id`),
    INDEX `idx_enrollment_student` (`student_id`),
    CONSTRAINT `fk_enrollment_exam` FOREIGN KEY (`exam_id`) REFERENCES `exam` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_enrollment_student` FOREIGN KEY (`student_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
