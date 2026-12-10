package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.AgentEvent;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AgentEventRepository extends JpaRepository<AgentEvent, String> {

    List<AgentEvent> findBySessionIdOrderByTimestampDesc(String sessionId);

    List<AgentEvent> findBySessionIdAndType(String sessionId, com.supnum.examplatform.entity.AgentEventType type);
}
