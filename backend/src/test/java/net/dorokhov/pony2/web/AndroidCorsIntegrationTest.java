package net.dorokhov.pony2.web;

import net.dorokhov.pony2.ApiTemplate;
import net.dorokhov.pony2.InstallingIntegrationTest;
import net.dorokhov.pony2.api.user.domain.User;
import net.dorokhov.pony2.api.user.service.UserService;
import net.dorokhov.pony2.api.user.service.command.UserCreationCommand;
import net.dorokhov.pony2.api.user.service.exception.DuplicateEmailException;
import net.dorokhov.pony2.web.dto.AuthenticationDto;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

public class AndroidCorsIntegrationTest extends InstallingIntegrationTest {

    private static final String ANDROID_ORIGIN = "https://localhost";
    private static final String WEB_ORIGIN = "https://pony.example";

    @Autowired
    private ApiTemplate apiTemplate;

    @Autowired
    private UserService userService;

    @Test
    public void shouldAllowAndroidPreflight() {
        ResponseEntity<Void> response = preflight(ANDROID_ORIGIN, HttpMethod.GET, "/api/user");

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
        assertThat(response.getHeaders().getAccessControlAllowHeaders()).contains(HttpHeaders.AUTHORIZATION, HttpHeaders.CONTENT_TYPE);
        assertThat(response.getHeaders().getAccessControlAllowCredentials()).isFalse();
        assertThat(preflight(ANDROID_ORIGIN, HttpMethod.POST, "/api/frontend/log").getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
        assertThat(preflight(ANDROID_ORIGIN, HttpMethod.GET, "/api/installation/status").getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
        assertThat(preflight(ANDROID_ORIGIN, HttpMethod.POST, "/api/installation").getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
        assertThat(preflight(ANDROID_ORIGIN, HttpMethod.GET, "/api/file/audio/song").getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
        assertThat(preflight(ANDROID_ORIGIN, HttpMethod.GET, "/api/admin/llm/evaluation").getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
    }

    @Test
    public void shouldRejectPreflightOutsideAndroidPolicy() {
        assertThat(preflight(WEB_ORIGIN, HttpMethod.GET, "/api/user").getHeaders().getAccessControlAllowOrigin()).isNull();
        assertThat(preflight(ANDROID_ORIGIN, HttpMethod.GET, "/").getHeaders().getAccessControlAllowOrigin()).isNull();
    }

    private ResponseEntity<Void> preflight(String origin, HttpMethod method, String path) {
        return apiTemplate.getRestClient().method(HttpMethod.OPTIONS)
                .uri(path)
                .header(HttpHeaders.ORIGIN, origin)
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, method.name())
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, HttpHeaders.AUTHORIZATION + ", " + HttpHeaders.CONTENT_TYPE)
                .retrieve()
                .toBodilessEntity();
    }

    @Test
    public void shouldRequireAuthenticationForAndroidApi() {
        ResponseEntity<Void> unauthorized = apiTemplate.getRestClient().get()
                .uri("/api/user")
                .header(HttpHeaders.ORIGIN, ANDROID_ORIGIN)
                .retrieve()
                .toBodilessEntity();

        assertThat(unauthorized.getStatusCode()).isSameAs(HttpStatus.UNAUTHORIZED);
        assertThat(unauthorized.getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();
        ResponseEntity<Void> forbidden = apiTemplate.getRestClient().get()
                .uri("/api/user")
                .header(HttpHeaders.ORIGIN, ANDROID_ORIGIN)
                .header(HttpHeaders.COOKIE, "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(forbidden.getStatusCode()).isSameAs(HttpStatus.FORBIDDEN);
    }

    @Test
    public void shouldRequireAdminRoleForAndroidApi() throws DuplicateEmailException {
        User user = userService.create(new UserCreationCommand()
                .setName("Listener")
                .setEmail("listener@example.com")
                .setPassword(ADMIN_PASSWORD)
                .setRoles(Set.of(User.Role.USER)));
        AuthenticationDto authentication = apiTemplate.authenticate(user.getEmail(), ADMIN_PASSWORD);

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/admin/users")
                .header(HttpHeaders.ORIGIN, ANDROID_ORIGIN)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.FORBIDDEN);
        assertThat(response.getHeaders().getAccessControlAllowOrigin()).isEqualTo(ANDROID_ORIGIN);
    }

    @Test
    public void shouldAllowWebRequestThroughTlsTerminatingProxy() {
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();
        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/user")
                .header(HttpHeaders.ORIGIN, WEB_ORIGIN)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getHeaders().getAccessControlAllowOrigin()).isNull();
    }
}
