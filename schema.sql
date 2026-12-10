-- ============================================================
-- SUPNUM Exam Platform — MySQL DDL Schema
-- ============================================================
-- Engine  : InnoDB
-- Charset : utf8mb4
-- PKs     : CHAR(36) UUIDs
-- Every table has created_at / updated_at timestamps
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ------------------------------------------------------------
-- User
-- Stores all platform users (students, teachers, admins).
-- Passwords are bcrypt/argon2 hashes — never plaintext.
-- ------------------------------------------------------------
CREATE TABLE `user` (
    `id`            CHAR(36)     NOT NULL,
    `username`      VARCHAR(64)  NOT NULL,
    `full_name`     VARCHAR(128) NOT NULL,
    `role`          ENUM('STUDENT','TEACHER','ADMIN') NOT NULL DEFAULT 'STUDENT',
    `password_hash` VARCHAR(255) NOT NULL,
    `created_at`    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_user_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Platform users — students, teachers, and administrators.';

-- ------------------------------------------------------------
-- Exam
-- Top-level exam definition. Type determines whether the
-- anti-AI lockdown agent (L1_CODING) or isolated VPN
-- targets (L2_CTF) are used.
-- ------------------------------------------------------------
CREATE TABLE `exam` (
    `id`          CHAR(36)     NOT NULL,
    `title`       VARCHAR(200) NOT NULL,
    `type`        ENUM('L1_CODING','L2_CTF') NOT NULL,
    `description` TEXT,
    `start_time`  DATETIME     NOT NULL,
    `end_time`    DATETIME     NOT NULL,
    `created_at`  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_exam_start_time` (`start_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Exam definitions — L1 coding lockdown or L2 CTF-style.';

-- ------------------------------------------------------------
-- ExamSession
-- One row per student per exam. The token is a random secret
-- used by the monitoring agent or VPN handshake to authenticate
-- the session. Status tracks the student lifecycle.
-- ------------------------------------------------------------
CREATE TABLE `exam_session` (
    `id`         CHAR(36)  NOT NULL,
    `exam_id`    CHAR(36)  NOT NULL,
    `student_id` CHAR(36)  NOT NULL,
    `token`      CHAR(64)  NOT NULL,
    `status`     ENUM('NOT_STARTED','IN_PROGRESS','COMPLETED','FLAGGED') NOT NULL DEFAULT 'NOT_STARTED',
    `started_at` DATETIME           DEFAULT NULL,
    `ended_at`   DATETIME           DEFAULT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_session_token` (`token`),
    INDEX `idx_session_exam`    (`exam_id`),
    INDEX `idx_session_student` (`student_id`),
    INDEX `idx_session_status`  (`status`),
    CONSTRAINT `fk_session_exam`
        FOREIGN KEY (`exam_id`)    REFERENCES `exam` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_session_student`
        FOREIGN KEY (`student_id`) REFERENCES `user` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Per-student exam session — tracks lifecycle, token auth, and status.';

-- ------------------------------------------------------------
-- Challenge
-- Individual challenges within an exam. order_index controls
-- display / unlock ordering on the student dashboard.
-- ------------------------------------------------------------
CREATE TABLE `challenge` (
    `id`          CHAR(36)     NOT NULL,
    `exam_id`     CHAR(36)     NOT NULL,
    `title`       VARCHAR(200) NOT NULL,
    `description` TEXT         NOT NULL,
    `order_index` INT          NOT NULL DEFAULT 0,
    `created_at`  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_challenge_exam` (`exam_id`),
    CONSTRAINT `fk_challenge_exam`
        FOREIGN KEY (`exam_id`) REFERENCES `exam` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Challenges belonging to an exam, ordered by order_index.';

-- ------------------------------------------------------------
-- FlagInstance
-- Each student gets a unique flag value per challenge. The
-- hash is stored so we can verify submissions without keeping
-- plaintext flags in the DB. captured_at is set on first
-- correct submission (nullable = not yet captured).
-- Unique on (challenge_id, session_id) enforces one flag per
-- student per challenge.
-- ------------------------------------------------------------
CREATE TABLE `flag_instance` (
    `id`              CHAR(36)     NOT NULL,
    `challenge_id`    CHAR(36)     NOT NULL,
    `session_id`      CHAR(36)     NOT NULL,
    `flag_value_hash` VARCHAR(255) NOT NULL,
    `captured_at`     DATETIME              DEFAULT NULL,
    `created_at`      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_flag_challenge_session` (`challenge_id`, `session_id`),
    INDEX `idx_flag_session` (`session_id`),
    CONSTRAINT `fk_flag_challenge`
        FOREIGN KEY (`challenge_id`) REFERENCES `challenge` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_flag_session`
        FOREIGN KEY (`session_id`)   REFERENCES `exam_session` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Per-student per-challenge flag instance. Hashed flag value, captured_at set on capture.';

-- ------------------------------------------------------------
-- Submission
-- Every flag submission attempt by a student. flag_instance_id
-- is nullable for legacy or manual submissions where the
-- instance lookup failed. submitted_at enables time-based
-- ranking and progress queries.
-- ------------------------------------------------------------
CREATE TABLE `submission` (
    `id`               CHAR(36)     NOT NULL,
    `session_id`       CHAR(36)     NOT NULL,
    `flag_instance_id` CHAR(36)              DEFAULT NULL,
    `submitted_value`  VARCHAR(255) NOT NULL,
    `is_correct`       TINYINT(1)   NOT NULL DEFAULT 0,
    `submitted_at`     DATETIME     NOT NULL,
    `created_at`       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_submission_session`       (`session_id`),
    INDEX `idx_submission_session_time`  (`session_id`, `submitted_at`),
    INDEX `idx_submission_flag_instance` (`flag_instance_id`),
    CONSTRAINT `fk_submission_session`
        FOREIGN KEY (`session_id`)       REFERENCES `exam_session` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_submission_flag_instance`
        FOREIGN KEY (`flag_instance_id`) REFERENCES `flag_instance` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Flag submission attempts. Composite index on (session_id, submitted_at) for progress/ranking queries.';

-- ------------------------------------------------------------
-- AgentEvent
-- Events reported by the monitoring agent on student PCs
-- (L1 coding exams). type categorises the event; details
-- is free-form JSON or text.
-- ------------------------------------------------------------
CREATE TABLE `agent_event` (
    `id`         CHAR(36)  NOT NULL,
    `session_id` CHAR(36)  NOT NULL,
    `type`       ENUM('PROCESS_KILLED','USB_BLOCKED','HEARTBEAT','VIOLATION','NETWORK_CHECK_FAILED') NOT NULL,
    `details`    TEXT,
    `timestamp`  DATETIME  NOT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_agent_event_session`      (`session_id`),
    INDEX `idx_agent_event_session_type` (`session_id`, `type`),
    INDEX `idx_agent_event_timestamp`    (`timestamp`),
    CONSTRAINT `fk_agent_event_session`
        FOREIGN KEY (`session_id`) REFERENCES `exam_session` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Monitoring agent events — heartbeat, violations, process kills, etc.';

-- ------------------------------------------------------------
-- TargetInstance
-- Isolated vulnerable VMs provisioned per student per challenge
-- for L2 CTF exams. The IP is the WireGuard-visible address.
-- status tracks whether the VM is running or has been stopped.
-- ------------------------------------------------------------
CREATE TABLE `target_instance` (
    `id`           CHAR(36)    NOT NULL,
    `challenge_id` CHAR(36)    NOT NULL,
    `session_id`   CHAR(36)    NOT NULL,
    `ip_address`   VARCHAR(45) NOT NULL COMMENT 'IPv4 or IPv6 address visible over WireGuard',
    `status`       ENUM('RUNNING','STOPPED') NOT NULL DEFAULT 'RUNNING',
    `created_at`   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`   TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    INDEX `idx_target_challenge` (`challenge_id`),
    INDEX `idx_target_session`   (`session_id`),
    CONSTRAINT `fk_target_challenge`
        FOREIGN KEY (`challenge_id`) REFERENCES `challenge` (`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_target_session`
        FOREIGN KEY (`session_id`)   REFERENCES `exam_session` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Per-student per-challenge isolated target VM instances for L2 CTF exams.';

-- ------------------------------------------------------------
-- VpnPeer
-- WireGuard peer configuration for each exam session. One
-- peer per session (unique on session_id). public_key is the
-- student-side WireGuard key; allowed_ips and assigned_ip are
-- the VPN routing configuration.
-- ------------------------------------------------------------
CREATE TABLE `vpn_peer` (
    `id`          CHAR(36)    NOT NULL,
    `session_id`  CHAR(36)    NOT NULL,
    `public_key`  VARCHAR(255) NOT NULL,
    `allowed_ips` VARCHAR(255) NOT NULL,
    `assigned_ip` VARCHAR(45)  NOT NULL,
    `created_at`  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_vpn_peer_session` (`session_id`),
    CONSTRAINT `fk_vpn_peer_session`
        FOREIGN KEY (`session_id`) REFERENCES `exam_session` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='WireGuard peer config for L2 CTF sessions — one peer per exam session.';

-- ============================================================
-- Progress View
-- Calculates per-session progress as:
--   correct_submissions / total_challenges_in_that_exam
-- Only counts the FIRST correct submission per challenge per
-- session (deduplication via subquery).
-- ============================================================
CREATE OR REPLACE VIEW `v_session_progress` AS
SELECT
    `es`.`id`          AS `session_id`,
    `es`.`exam_id`     AS `exam_id`,
    `es`.`student_id`  AS `student_id`,
    `ec`.`total`       AS `total_challenges`,
    COALESCE(`cc`.`correct`, 0) AS `correct_submissions`,
    ROUND(
        COALESCE(`cc`.`correct`, 0) / `ec`.`total` * 100,
        2
    ) AS `progress_pct`
FROM `exam_session` `es`
-- total challenges for this exam
JOIN (
    SELECT `exam_id`, COUNT(*) AS `total`
    FROM `challenge`
    GROUP BY `exam_id`
) `ec` ON `ec`.`exam_id` = `es`.`exam_id`
-- count distinct challenges with at least one correct submission
LEFT JOIN (
    SELECT `s`.`session_id`, COUNT(DISTINCT `s`.`flag_instance_id`) AS `correct`
    FROM `submission` `s`
    WHERE `s`.`is_correct` = 1
      AND `s`.`flag_instance_id` IS NOT NULL
    GROUP BY `s`.`session_id`
) `cc` ON `cc`.`session_id` = `es`.`id`;

SET FOREIGN_KEY_CHECKS = 1;
