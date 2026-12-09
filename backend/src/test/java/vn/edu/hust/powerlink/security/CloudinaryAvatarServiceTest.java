package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.exception.ServiceUnavailableException;
import vn.edu.hust.powerlink.config.PowerlinkCloudinaryProperties;

class CloudinaryAvatarServiceTest {

    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-06T12:00:00Z"), ZoneOffset.UTC);

    @Test
    void computesDeterministicSignatureUploadsAndDestroysAgainstMockServer() throws IOException {
        AtomicReference<String> uploadBodyCapture = new AtomicReference<>("");
        AtomicReference<String> destroyBodyCapture = new AtomicReference<>("");
        AtomicInteger statusToReturn = new AtomicInteger(200);

        HttpServer server = startMockCloudinaryServer(uploadBodyCapture, destroyBodyCapture, statusToReturn);
        verifyAgainstMockServer(server, uploadBodyCapture, destroyBodyCapture, statusToReturn);
    }

    private void verifyAgainstMockServer(
            HttpServer server,
            AtomicReference<String> uploadBodyCapture,
            AtomicReference<String> destroyBodyCapture,
            AtomicInteger statusToReturn
    ) {
        try {
            String baseUrl = "http://" + InetAddress.getLoopbackAddress().getHostAddress()
                    + ":" + server.getAddress().getPort();
            PowerlinkCloudinaryProperties props = new PowerlinkCloudinaryProperties(
                    "demo-cloud",
                    "test-api-key",
                    "test-api-secret",
                    "",
                    baseUrl
            );
            MockEnvironment env = new MockEnvironment().withProperty("dummy", "1");
            env.setActiveProfiles("test");

            CloudinaryAvatarService service = new CloudinaryAvatarService(
                    props,
                    env,
                    JsonMapper.builder().build(),
                    FIXED_CLOCK
            );

            assertThat(service.isConfigured()).isTrue();
            AvatarImageValidator.ValidatedAvatar avatar = new AvatarImageValidator.ValidatedAvatar(
                    new byte[]{1, 2, 3}, "png", 64, 64
            );
            CloudinaryAvatarService.UploadResult result = service.uploadAvatar(42L, avatar);
            assertThat(result.secureUrl()).isEqualTo(
                    "https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/"
                            + "v1/powerlink/test/avatars/user_42.png"
            );
            assertThat(result.publicId()).isEqualTo("powerlink/test/avatars/user_42");

            TreeMap<String, String> expectedParams = new TreeMap<>();
            expectedParams.put("folder", "powerlink/test/avatars");
            expectedParams.put("invalidate", "true");
            expectedParams.put("overwrite", "true");
            expectedParams.put("public_id", "user_42");
            expectedParams.put("timestamp", Long.toString(FIXED_CLOCK.instant().getEpochSecond()));
            expectedParams.put("transformation", "c_fill,g_auto,w_256,h_256");
            String expectedSig = CloudinaryAvatarService.computeSha1Signature(expectedParams, "test-api-secret");

            assertThat(uploadBodyCapture.get())
                    .contains("powerlink/test/avatars")
                    .contains("user_42")
                    .contains("c_fill,g_auto,w_256,h_256")
                    .doesNotContain("f_auto")
                    .contains(expectedSig)
                    .doesNotContain("test-api-secret");

            service.destroyAsset("powerlink/test/avatars/user_42");
            assertThat(destroyBodyCapture.get()).contains("powerlink%2Ftest%2Favatars%2Fuser_42");

            statusToReturn.set(500);
            assertThatThrownBy(() -> service.uploadAvatar(42L, avatar))
                    .isInstanceOf(ServiceUnavailableException.class)
                    .hasFieldOrPropertyWithValue("code", "MEDIA_UPLOAD_FAILED")
                    .hasMessageNotContaining("test-api-secret");
        } finally {
            server.stop(0);
        }
    }

    private static HttpServer startMockCloudinaryServer(
            AtomicReference<String> uploadBodyCapture,
            AtomicReference<String> destroyBodyCapture,
            AtomicInteger statusToReturn
    ) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/demo-cloud/image/upload", exchange -> {
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            uploadBodyCapture.set(new String(reqBytes, StandardCharsets.UTF_8));
            int code = statusToReturn.get();
            byte[] resp = code == 200
                    ? ("{\"secure_url\":\"https://res.cloudinary.com/demo-cloud/image/upload/"
                            + "v1/powerlink/test/avatars/user_42.png\","
                            + "\"public_id\":\"powerlink/test/avatars/user_42\"}")
                            .getBytes(StandardCharsets.UTF_8)
                    : "{\"error\":{\"message\":\"upstream failure\"}}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        server.createContext("/demo-cloud/image/destroy", exchange -> {
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            destroyBodyCapture.set(new String(reqBytes, StandardCharsets.UTF_8));
            int code = statusToReturn.get();
            byte[] resp = code == 200
                    ? "{\"result\":\"ok\"}".getBytes(StandardCharsets.UTF_8)
                    : "{\"error\":{\"message\":\"destroy failed\"}}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        server.start();
        return server;
    }

    @Test
    void returnsMediaUploadNotConfiguredWhenCredentialsAreMissing() {
        CloudinaryAvatarService unconfigured = new CloudinaryAvatarService(
                new PowerlinkCloudinaryProperties(),
                new MockEnvironment(),
                JsonMapper.builder().build(),
                FIXED_CLOCK
        );
        assertThat(unconfigured.isConfigured()).isFalse();
        AvatarImageValidator.ValidatedAvatar avatar = new AvatarImageValidator.ValidatedAvatar(
                new byte[]{1, 2, 3}, "png", 64, 64
        );
        assertThatThrownBy(() -> unconfigured.uploadAvatar(1L, avatar))
                .isInstanceOf(ServiceUnavailableException.class)
                .hasFieldOrPropertyWithValue("code", "MEDIA_UPLOAD_NOT_CONFIGURED");
    }

    @Test
    void toOptimizedDeliveryUrlInsertsAutoDeliverySegmentIdempotently() {
        assertThat(CloudinaryAvatarService.toOptimizedDeliveryUrl(null)).isNull();
        assertThat(CloudinaryAvatarService.toOptimizedDeliveryUrl("  ")).isEqualTo("  ");
        assertThat(CloudinaryAvatarService.toOptimizedDeliveryUrl("https://example.com/avatar.png"))
                .isEqualTo("https://example.com/avatar.png");
        String raw = "https://res.cloudinary.com/demo/image/upload/v123/powerlink/prod/avatars/user_7.webp";
        String optimized = CloudinaryAvatarService.toOptimizedDeliveryUrl(raw);
        assertThat(optimized).isEqualTo(
                "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v123/powerlink/prod/avatars/user_7.webp"
        );
        assertThat(CloudinaryAvatarService.toOptimizedDeliveryUrl(optimized)).isEqualTo(optimized);
    }
}
