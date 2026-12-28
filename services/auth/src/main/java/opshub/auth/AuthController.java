package opshub.auth;

import java.util.Map;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AuthController {
    record Signup(@Email @NotBlank @Size(max = 254) String email, @NotBlank @Size(max = 80) String displayName,
                  @NotBlank @Size(max = 72) String password, @Size(max = 256) String inviteCode) {}
    record Login(@Email @NotBlank @Size(max = 254) String email, @NotBlank @Size(max = 72) String password) {}
    record Update(String role, Boolean active, @Size(min = 1, max = 80) String displayName) {}
    record Session(String token, long expiresIn, Users.User user) {}

    private final Users users;
    private final JwtEncoder encoder;

    AuthController(Users users, JwtEncoder encoder) {
        this.users = users;
        this.encoder = encoder;
    }

    private Session session(Users.User user) {
        return new Session(Security.token(encoder, user.id(), user.role()), Security.TTL_SECONDS, user);
    }

    @GetMapping("/health")
    Map<String, String> health() {
        return Map.of("status", "ok");
    }

    @PostMapping("/api/auth/signup")
    @ResponseStatus(HttpStatus.CREATED)
    Session signup(@Valid @RequestBody Signup request) {
        return session(users.signup(request.email(), request.displayName(), request.password(), request.inviteCode()));
    }

    @PostMapping("/api/auth/login")
    Session login(@Valid @RequestBody Login request) {
        return session(users.login(request.email(), request.password()));
    }

    @GetMapping("/api/auth/me")
    Users.User me(@AuthenticationPrincipal Jwt token) {
        return users.current(token.getSubject());
    }

    @GetMapping("/api/auth/users")
    Object list(@RequestParam(required = false) String after) {
        return users.list(after);
    }

    @PatchMapping("/api/auth/users/{id}")
    Users.User update(@AuthenticationPrincipal Jwt token, @PathVariable UUID id, @Valid @RequestBody Update update) {
        if (update.displayName() != null && update.displayName().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Display name cannot be blank");
        }
        return users.update(UUID.fromString(token.getSubject()), id, update.role(), update.active(), update.displayName());
    }

    @DeleteMapping("/api/auth/users/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deactivate(@AuthenticationPrincipal Jwt token, @PathVariable UUID id) {
        users.update(UUID.fromString(token.getSubject()), id, null, false, null);
    }
}
