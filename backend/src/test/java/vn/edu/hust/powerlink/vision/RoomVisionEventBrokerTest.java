package vn.edu.hust.powerlink.vision;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import vn.edu.hust.powerlink.common.exception.RateLimitExceededException;
import vn.edu.hust.powerlink.config.PowerlinkVisionProperties;

class RoomVisionEventBrokerTest {

    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-12T06:00:00Z"), ZoneOffset.UTC);

    @Test
    void enforcesPerUserPerRoomEvictionAndRejectsRoomOrGlobalOverflowWithoutEvictingOtherUsers() {
        PowerlinkVisionProperties props = new PowerlinkVisionProperties(
                true,
                "secret",
                "http://vision-service:8002",
                15L,
                120L,
                3,
                2,
                4
        );
        RoomVisionEventBroker broker = new RoomVisionEventBroker(props, FIXED_CLOCK);

        SseEmitter u1First = broker.subscribe("D4-201", "stu:20230001");
        SseEmitter u1Second = broker.subscribe("D4-201", "stu:20230001");
        assertThat(broker.activeConnectionCount("D4-201", "stu:20230001")).isEqualTo(2);

        // 3rd emitter for same user in same room evicts oldest of u1 only (keeps count=2).
        SseEmitter u1Third = broker.subscribe("D4-201", "stu:20230001");
        assertThat(u1First).isNotSameAs(u1Third);
        assertThat(u1Second).isNotNull();
        assertThat(broker.activeConnectionCount("D4-201", "stu:20230001")).isEqualTo(2);

        // 2nd user takes 3rd slot in D4-201 -> room cap 3 reached.
        broker.subscribe("D4-201", "stu:20230002");
        assertThat(broker.activeConnectionCount("D4-201")).isEqualTo(3);

        // 3rd user in D4-201 is rejected with 429 without evicting u1 or u2.
        assertThatThrownBy(() -> broker.subscribe("D4-201", "stu:20230003"))
                .isInstanceOf(RateLimitExceededException.class);
        assertThat(broker.activeConnectionCount("D4-201")).isEqualTo(3);
        assertThat(broker.activeConnectionCount("D4-201", "stu:20230001")).isEqualTo(2);
        assertThat(broker.activeConnectionCount("D4-201", "stu:20230002")).isEqualTo(1);

        // Another room takes 4th global slot -> global cap 4 reached.
        broker.subscribe("D9-306", "stu:20230003");
        assertThat(broker.totalActiveConnectionCount()).isEqualTo(4);

        // New user in D9-306 hits global cap 4 -> rejected without evicting anyone.
        assertThatThrownBy(() -> broker.subscribe("D9-306", "stu:20230004"))
                .isInstanceOf(RateLimitExceededException.class);
        assertThat(broker.totalActiveConnectionCount()).isEqualTo(4);

        broker.shutdown();
        assertThat(broker.totalActiveConnectionCount()).isZero();
    }
}
