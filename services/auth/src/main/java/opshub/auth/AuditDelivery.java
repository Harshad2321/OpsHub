package opshub.auth;

import java.net.http.HttpClient;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
class AuditDelivery {
    record Event(UUID id, String payload, OffsetDateTime createdAt) {}

    private static final Logger LOG = LoggerFactory.getLogger(AuditDelivery.class);
    private final JdbcClient db;
    private final RestClient client;
    private final ObjectMapper json;

    AuditDelivery(JdbcClient db, ObjectMapper json, @Value("${opshub.task-origin}") String origin,
                  @Value("${opshub.internal-key}") String key) {
        this.db = db;
        this.json = json;
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(4)).build());
        factory.setReadTimeout(Duration.ofSeconds(5));
        this.client = RestClient.builder().baseUrl(origin).requestFactory(factory)
                .defaultHeader("X-Internal-Key", key).build();
    }

    @Scheduled(fixedDelay = 3000)
    void deliver() {
        var events = db.sql("SELECT id, payload::text, created_at FROM user_audit_outbox ORDER BY created_at LIMIT 25")
                .query(Event.class).list();
        for (Event event : events) {
            try {
                JsonNode payload = json.readTree(event.payload());
                client.post().uri("/internal/audit")
                        .body(Map.of("id", event.id(), "createdAt", event.createdAt().toInstant().toString(),
                                "event", payload))
                        .retrieve().toBodilessEntity();
                db.sql("DELETE FROM user_audit_outbox WHERE id = :id").param("id", event.id()).update();
            } catch (Exception ex) {
                LOG.warn("Audit delivery will retry ({})", ex.getClass().getSimpleName());
                break;
            }
        }
    }
}
