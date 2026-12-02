package co.motosys.notify.service;

import co.motosys.notify.repository.NotificationStore;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PartReviewScheduler {
    private record Due(UUID id, UUID motorcycle, UUID owner, String plate, String part,
                       String position, Instant date, int kilometers, boolean byMileage) {}

    private final JdbcTemplate postgres;
    private final NotificationStore notices;

    public PartReviewScheduler(JdbcTemplate postgres, NotificationStore notices) {
        this.postgres = postgres;
        this.notices = notices;
    }

    @Scheduled(fixedDelayString = "${motosys.reminder-delay-ms:30000}")
    @Transactional
    public void resolve() {
        if (!Boolean.TRUE.equals(postgres.queryForObject(
                "SELECT to_regclass('part_reviews') IS NOT NULL", Boolean.class))) {
            return;
        }
        var due = postgres.query("""
                SELECT p.event_id,p.motorcycle_id,m.owner_id,m.plate,p.part_label,p.part_position,
                       p.due_at,p.kilometers,
                       p.mileage_reached_at IS NOT NULL AND
                       (p.due_at IS NULL OR p.mileage_reached_at < p.due_at) AS by_mileage
                FROM part_reviews p JOIN motorcycles m ON m.id=p.motorcycle_id
                WHERE p.status='PENDING' AND (p.due_at<=now() OR p.mileage_reached_at IS NOT NULL)
                ORDER BY least(p.due_at,p.mileage_reached_at),p.event_id
                LIMIT 50 FOR UPDATE OF p SKIP LOCKED
                """, (row, index) -> {
            Timestamp date = row.getTimestamp("due_at");
            return new Due(row.getObject("event_id", UUID.class), row.getObject("motorcycle_id", UUID.class),
                    row.getObject("owner_id", UUID.class), row.getString("plate"), row.getString("part_label"),
                    row.getString("part_position"), date == null ? null : date.toInstant(),
                    row.getInt("kilometers"), row.getBoolean("by_mileage"));
        });
        for (Due row : due) {
            String threshold = row.byMileage() ? "se alcanzaron los " + row.kilometers() + " km"
                    : "llegó la fecha programada (" + row.date().atZone(ZoneId.of("America/Bogota")).toLocalDate() + ")";
            String position = "General".equals(row.position()) ? "" : " (" + row.position() + ")";
            notices.put("part-review:" + row.id(), row.owner(), row.motorcycle(), "PART_REVIEW",
                    row.plate(), "Revisa " + row.part() + position + ". " + threshold + ".");
            postgres.update("UPDATE part_reviews SET status='SENT' WHERE event_id=?", row.id());
        }
    }
}
