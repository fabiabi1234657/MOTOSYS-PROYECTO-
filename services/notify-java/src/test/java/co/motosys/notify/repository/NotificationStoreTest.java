package co.motosys.notify.repository;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mongodb.client.result.UpdateResult;
import co.motosys.notify.model.Event;
import java.util.List;
import java.util.UUID;
import org.bson.BsonString;
import org.bson.Document;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.jdbc.core.JdbcTemplate;

class NotificationStoreTest {
    @Test
    void workshopEventIsDeliveredToMotorcycleOwner() {
        var mongo = mock(MongoTemplate.class);
        var postgres = mock(JdbcTemplate.class);
        var owner = UUID.randomUUID();
        var mechanic = UUID.randomUUID();
        var motorcycle = UUID.randomUUID();
        var event = new Event(UUID.randomUUID(), Event.Kind.MAINTENANCE, motorcycle, mechanic);
        when(postgres.queryForList(any(String.class), eq(UUID.class), eq(motorcycle))).thenReturn(List.of(owner));
        when(mongo.upsert(any(Query.class), any(Update.class), eq(NotificationStore.Notice.class)))
                .thenReturn(UpdateResult.acknowledged(0, 0L, new BsonString(event.id().toString())));

        assertTrue(new NotificationStore(mongo, postgres).accept(event));

        var update = ArgumentCaptor.forClass(Update.class);
        verify(mongo).upsert(any(Query.class), update.capture(), eq(NotificationStore.Notice.class));
        var inserted = update.getValue().getUpdateObject().get("$setOnInsert", Document.class);
        assertEquals(owner.toString(), inserted.getString("userId"));
        assertEquals(motorcycle.toString(), inserted.getString("motorcycleId"));
    }
}
