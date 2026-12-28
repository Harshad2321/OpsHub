package opshub.auth;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SecurityTest {
    private final Security security = new Security();
    private final String key = "local-junit-secret-with-more-than-32-bytes";

    @Test
    void validTokenContainsSubjectAudienceRoleAndExpiry() {
        var secret = security.jwtKey(key);
        var id = UUID.randomUUID();
        var token = security.jwtDecoder(secret).decode(Security.token(security.jwtEncoder(secret), id, "manager"));
        assertThat(token.getSubject()).isEqualTo(id.toString());
        assertThat(token.getAudience()).isEqualTo(List.of("opshub"));
        assertThat(token.getClaimAsString("role")).isEqualTo("manager");
        assertThat(token.getExpiresAt()).isEqualTo(token.getIssuedAt().plusSeconds(900));
    }

    @Test
    void decoderRejectsTokensSignedWithAnotherKey() {
        var token = Security.token(security.jwtEncoder(security.jwtKey(key)), UUID.randomUUID(), "admin");
        var other = security.jwtDecoder(security.jwtKey("a-different-junit-secret-with-32-bytes"));
        assertThatThrownBy(() -> other.decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void rejectsInsufficientSigningKey() {
        assertThatThrownBy(() -> security.jwtKey("short")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void emailNormalizationIsCaseInsensitive() {
        assertThat(Users.email("  Admin@OpsHub.Test ")).isEqualTo("admin@opshub.test");
    }

    @Test
    void rejectsPasswordsOutsideBcryptLimits() {
        assertThatThrownBy(() -> Users.validPassword("short")).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> Users.validPassword("漢".repeat(25))).isInstanceOf(ResponseStatusException.class);
        assertThat(Users.validPassword("a-valid-password")).isEqualTo("a-valid-password");
    }

    @Test
    void emptyInviteIsNotEquivalentToMissingInvite() {
        assertThat(Users.sameSecret("", null)).isFalse();
        assertThat(Users.sameSecret("invite", "invite")).isTrue();
        assertThat(Users.sameSecret("invite", "other")).isFalse();
    }
}
