package opshub.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

@Service
class Users {
    record User(UUID id, String email, String displayName, String role, boolean active) {}
    record Credential(UUID id, String passwordHash) {}

    private final JdbcClient db;
    private final BCryptPasswordEncoder passwords;
    private final ObjectMapper json;
    private final String dummyHash;
    private final String signupCode;
    private static final String FIELDS = "id, email, display_name, role, active";

    Users(JdbcClient db, BCryptPasswordEncoder passwords, ObjectMapper json,
          @Value("${opshub.signup-code}") String signupCode) {
        this.db = db;
        this.passwords = passwords;
        this.json = json;
        this.dummyHash = passwords.encode(UUID.randomUUID().toString());
        this.signupCode = signupCode;
    }

    static String email(String input) {
        return input.strip().toLowerCase(Locale.ROOT);
    }

    static String validPassword(String password) {
        if (password.length() < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use 12 or more characters and at most 72 UTF-8 bytes");
        }
        return password;
    }

    static boolean sameSecret(String left, String right) {
        return right != null && MessageDigest.isEqual(left.getBytes(StandardCharsets.UTF_8),
                right.getBytes(StandardCharsets.UTF_8));
    }

    @Transactional
    public User signup(String address, String name, String password, String code) {
        if (!signupCode.isEmpty() && !sameSecret(signupCode, code)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "A valid invite code is required");
        }
        try {
            var user = db.sql("""
                    INSERT INTO users(email, display_name, password_hash, role)
                    VALUES (:email, :name, :password, 'member') RETURNING
                    """ + FIELDS)
                    .param("email", email(address)).param("name", name.strip())
                    .param("password", passwords.encode(validPassword(password))).query(User.class).single();
            audit("user.signed_up", user.id(), user);
            return user;
        } catch (DuplicateKeyException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
        }
    }

    User login(String address, String password) {
        var credential = db.sql("SELECT id, password_hash FROM users WHERE email = :email AND active")
                .param("email", email(address)).query(Credential.class).optional();
        String hash = credential.map(Credential::passwordHash).orElse(dummyHash);
        if (password.getBytes(StandardCharsets.UTF_8).length > 72
                || !passwords.matches(password, hash) || credential.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid email or password");
        }
        return current(credential.get().id().toString());
    }

    User current(String id) {
        try {
            return db.sql("SELECT " + FIELDS + " FROM users WHERE id = :id AND active")
                    .param("id", UUID.fromString(id)).query(User.class).optional()
                    .orElseThrow(() -> new InvalidBearerTokenException("Account is inactive"));
        } catch (IllegalArgumentException ex) {
            throw new InvalidBearerTokenException("Invalid subject");
        }
    }

    List<User> list(String after) {
        if (after == null) {
            return db.sql("SELECT " + FIELDS + " FROM users ORDER BY id LIMIT 100").query(User.class).list();
        }
        try {
            return db.sql("SELECT " + FIELDS + " FROM users WHERE id > :after ORDER BY id LIMIT 100")
                    .param("after", UUID.fromString(after)).query(User.class).list();
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid pagination cursor");
        }
    }

    @Transactional
    public User update(UUID actor, UUID id, String role, Boolean active, String displayName) {
        db.sql("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE").update();
        if (!current(actor.toString()).role().equals("admin")) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Administrator role required");
        }
        var before = db.sql("SELECT " + FIELDS + " FROM users WHERE id = :id")
                .param("id", id).query(User.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
        String nextRole = role == null ? before.role() : role;
        boolean nextActive = active == null ? before.active() : active;
        if (!Set.of("admin", "manager", "member").contains(nextRole)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown role");
        }
        if (before.active() && before.role().equals("admin") && (!nextActive || !nextRole.equals("admin"))
                && db.sql("SELECT count(*) FROM users WHERE active AND role = 'admin'").query(Long.class).single() == 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Keep at least one active admin");
        }
        var user = db.sql("""
                UPDATE users SET role = :role, active = :active, display_name = :name
                WHERE id = :id RETURNING
                """ + FIELDS)
                .param("role", nextRole).param("active", nextActive).param("id", id)
                .param("name", displayName == null ? before.displayName() : displayName.strip())
                .query(User.class).single();
        if (!user.equals(before)) {
            audit(nextActive ? "user.updated" : "user.deactivated", actor, user);
        }
        return user;
    }

    private void audit(String action, UUID actor, User target) {
        try {
            String payload = json.writeValueAsString(Map.of("action", action, "actorId", actor,
                    "entityId", target.id(), "label", target.displayName()));
            db.sql("INSERT INTO user_audit_outbox(payload) VALUES (CAST(:payload AS jsonb))")
                    .param("payload", payload).update();
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Cannot serialize audit event", ex);
        }
    }

    @Bean
    ApplicationRunner bootstrap(@Value("${opshub.bootstrap-email}") String address,
                                @Value("${opshub.bootstrap-password}") String password) {
        return args -> {
            if (address.isBlank() && password.isEmpty()) {
                return;
            }
            if (address.isBlank()) {
                throw new IllegalArgumentException("ADMIN_EMAIL is required with ADMIN_PASSWORD");
            }
            db.sql("""
                    INSERT INTO users(email, display_name, password_hash, role)
                    VALUES (:email, 'Workspace Admin', :hash, 'admin') ON CONFLICT(email) DO NOTHING
                    """).param("email", email(address))
                    .param("hash", passwords.encode(validPassword(password))).update();
        };
    }
}
