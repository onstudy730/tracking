package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.VpnPeer;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface VpnPeerRepository extends JpaRepository<VpnPeer, String> {

    Optional<VpnPeer> findBySessionId(String sessionId);
}
