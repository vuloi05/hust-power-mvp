package vn.edu.hust.powerlink.topology;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClassShiftRepository extends JpaRepository<ClassShiftEntity, Long> {

    List<ClassShiftEntity> findAllByOrderBySortOrderAsc();
}
