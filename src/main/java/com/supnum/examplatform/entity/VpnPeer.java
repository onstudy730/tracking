package com.supnum.examplatform.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.annotations.UpdateTimestamp;
import org.hibernate.type.SqlTypes;

import java.time.LocalDateTime;

@Entity
@Table(name = "vpn_peer")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class VpnPeer {

    @Id
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(length = 36, columnDefinition = "CHAR(36)")
    private String id;

    @OneToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "session_id", nullable = false, unique = true)
    private ExamSession session;

    @Column(name = "public_key", nullable = false, length = 255)
    private String publicKey;

    @Column(name = "allowed_ips", nullable = false, length = 255)
    private String allowedIps;

    @Column(name = "assigned_ip", nullable = false, length = 45)
    private String assignedIp;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
}
