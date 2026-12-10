package com.supnum.examplatform.repository;

import com.supnum.examplatform.entity.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Optional;

public interface UserRepository extends JpaRepository<User, String> {

    Optional<User> findByUsername(String username);

    boolean existsByUsername(String username);

    boolean existsByUsernameAndIdNot(String username, String id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.id = :id")
    Optional<User> findForUpdate(String id);

    @Transactional
    @Modifying
    @Query("""
            update User u set u.lastSignInAt = :time
            where u.id = :id and u.sessionVersion = :version
                and (u.lastSignInAt is null or u.lastSignInAt < :time)
            """)
    void recordSignIn(String id, long version, LocalDateTime time);
}
