package net.dorokhov.pony2.core.library.repository;

import net.dorokhov.pony2.api.library.domain.ScanJob;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ScanJobRepository extends JpaRepository<ScanJob, String> {

    boolean existsByStatusIn(Collection<ScanJob.Status> statuses);

    List<ScanJob> findByStatusIn(Collection<ScanJob.Status> statuses);
    
    Optional<ScanJob> findFirstByStatusOrderByUpdateDate(ScanJob.Status status);
    Optional<ScanJob> findFirstByStatusOrderByUpdateDateDesc(ScanJob.Status status);
}
