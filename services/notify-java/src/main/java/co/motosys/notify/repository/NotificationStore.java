package co.motosys.notify.repository;

import co.motosys.notify.model.Event;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.mapping.Document;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Repository;
import org.springframework.jdbc.core.JdbcTemplate;

@Repository
public class NotificationStore {
    @Document("notifications")
    public record Notice(@Id String id, String userId, String motorcycleId, String kind, Instant createdAt,
                         String plate, String message) {
        public Notice(String id, String userId, String motorcycleId, String kind, Instant createdAt) {
            this(id, userId, motorcycleId, kind, createdAt, null, null);
        }
    }

    private final MongoTemplate mongo;

    private final JdbcTemplate postgres;

    public NotificationStore(MongoTemplate mongo, JdbcTemplate postgres) {
        this.mongo = mongo;
        this.postgres = postgres;
    }

    public boolean accept(Event event) {
        List<UUID> owners = postgres.queryForList(
                "SELECT owner_id FROM motorcycles WHERE id=?", UUID.class, event.motorcycleId());
        return !owners.isEmpty() && put(event.id().toString(), owners.getFirst(), event.motorcycleId(), event.kind().name());
    }

    public boolean put(String id, UUID userId, UUID motorcycleId, String kind) {
        return put(id, userId, motorcycleId, kind, null, null);
    }

    public boolean put(String id, UUID userId, UUID motorcycleId, String kind, String plate, String message) {
        try {
            return mongo.upsert(Query.query(Criteria.where("_id").is(id)), new Update()
                .setOnInsert("userId", userId.toString())
                .setOnInsert("motorcycleId", motorcycleId.toString())
                .setOnInsert("kind", kind)
                .setOnInsert("plate", plate)
                .setOnInsert("message", message)
                .setOnInsert("createdAt", Instant.now()), Notice.class).getUpsertedId() != null;
        } catch (org.springframework.dao.DuplicateKeyException exception) {
            return false;
        }
    }

    public List<Notice> forUser(UUID user) {
        return mongo.find(Query.query(Criteria.where("userId").is(user.toString()))
                .with(Sort.by(Sort.Direction.DESC, "createdAt")).limit(100), Notice.class);
    }
}
