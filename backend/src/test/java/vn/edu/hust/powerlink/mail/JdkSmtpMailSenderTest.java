package vn.edu.hust.powerlink.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import javax.net.SocketFactory;
import javax.net.ssl.SSLSocketFactory;
import org.junit.jupiter.api.Test;
import vn.edu.hust.powerlink.RaceExecutors;
import vn.edu.hust.powerlink.config.PowerlinkMailProperties;

class JdkSmtpMailSenderTest {

    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-03T02:30:00Z"), ZoneOffset.UTC);
    private static final Executor MOCK_SMTP_EXECUTOR =
            RaceExecutors.virtualThreadPerTask("mock-smtp");

    @Test
    void sendsUtf8MailWithAuthPlainOverSmtpSocket()
            throws IOException, InterruptedException, ExecutionException, TimeoutException {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            CompletableFuture<List<String>> transcriptFuture = CompletableFuture.supplyAsync(
                    () -> acceptAuthPlainSession(server),
                    MOCK_SMTP_EXECUTOR
            );

            PowerlinkMailProperties props = new PowerlinkMailProperties(
                    "smtp",
                    loopbackHost,
                    server.getLocalPort(),
                    "mailer",
                    "secret-pass",
                    "no-reply@hustpower.id.vn",
                    false,
                    false,
                    2000L,
                    2000L
            );
            JdkSmtpMailSender sender = new JdkSmtpMailSender(
                    props,
                    FIXED_CLOCK,
                    SocketFactory.getDefault(),
                    (SSLSocketFactory) SSLSocketFactory.getDefault(),
                    false
            );

            sender.send(new MailMessage(
                    "student@sis.hust.edu.vn",
                    "[Hust Power] Mã đặt lại mật khẩu",
                    "Mã xác nhận: ABCD2345\nTiếng Việt có dấu & 日本語"
            ));

            List<String> transcript = transcriptFuture.get(5L, TimeUnit.SECONDS);
            assertThat(transcript.get(0)).isEqualTo("EHLO hustpower.id.vn");
            String expectedAuth = "AUTH PLAIN " + Base64.getEncoder()
                    .encodeToString("\0mailer\0secret-pass".getBytes(StandardCharsets.UTF_8));
            assertThat(transcript.get(1)).isEqualTo(expectedAuth);
            assertThat(transcript.get(2)).isEqualTo("MAIL FROM:<no-reply@hustpower.id.vn>");
            assertThat(transcript.get(3)).isEqualTo("RCPT TO:<student@sis.hust.edu.vn>");
            assertThat(transcript.get(4)).isEqualTo("DATA");
            assertThat(transcript).anySatisfy(line -> assertThat(line).startsWith("Subject: =?UTF-8?B?"));
            assertThat(transcript).contains("Content-Transfer-Encoding: base64");
            assertThat(transcript).contains("QUIT");

            String subjectLine = transcript.stream()
                    .filter(line -> line.startsWith("Subject: =?UTF-8?B?"))
                    .findFirst()
                    .orElseThrow();
            String encodedSubject = subjectLine.substring("Subject: =?UTF-8?B?".length(), subjectLine.length() - 2);
            assertThat(new String(Base64.getDecoder().decode(encodedSubject), StandardCharsets.UTF_8))
                    .isEqualTo("[Hust Power] Mã đặt lại mật khẩu");
        }
    }

    @Test
    void fallsBackToAuthLoginWhenOnlyLoginIsAdvertised()
            throws IOException, InterruptedException, ExecutionException, TimeoutException {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            CompletableFuture<List<String>> transcriptFuture = CompletableFuture.supplyAsync(
                    () -> acceptAuthLoginSession(server),
                    MOCK_SMTP_EXECUTOR
            );

            PowerlinkMailProperties props = new PowerlinkMailProperties(
                    "smtp",
                    loopbackHost,
                    server.getLocalPort(),
                    "user_login",
                    "pass_login",
                    "no-reply@hustpower.id.vn",
                    false,
                    false
            );
            JdkSmtpMailSender sender = new JdkSmtpMailSender(props, FIXED_CLOCK);
            sender.send(new MailMessage("student@sis.hust.edu.vn", "Reset", "Body"));

            List<String> transcript = transcriptFuture.get(5L, TimeUnit.SECONDS);
            assertThat(transcript).containsSequence(
                    "AUTH LOGIN",
                    Base64.getEncoder().encodeToString("user_login".getBytes(StandardCharsets.UTF_8)),
                    Base64.getEncoder().encodeToString("pass_login".getBytes(StandardCharsets.UTF_8)),
                    "MAIL FROM:<no-reply@hustpower.id.vn>"
            );
        }
    }

    @Test
    void refusesPlaintextDowngradeWhenStarttlsIsRequiredButNotAdvertised()
            throws IOException, InterruptedException, ExecutionException, TimeoutException {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            CompletableFuture<List<String>> transcriptFuture = CompletableFuture.supplyAsync(
                    () -> acceptStarttlsMissingSession(server),
                    MOCK_SMTP_EXECUTOR
            );

            PowerlinkMailProperties props = new PowerlinkMailProperties(
                    "smtp",
                    loopbackHost,
                    server.getLocalPort(),
                    "user",
                    "pass",
                    "no-reply@hustpower.id.vn",
                    true,
                    false
            );
            JdkSmtpMailSender sender = new JdkSmtpMailSender(props, FIXED_CLOCK);

            assertThatThrownBy(() -> sender.send(new MailMessage("s@sis.hust.edu.vn", "Subject", "Code")))
                    .isInstanceOf(MailDeliveryException.class)
                    .hasMessageContaining("STARTTLS");

            List<String> commands = transcriptFuture.get(5L, TimeUnit.SECONDS);
            assertThat(commands).containsExactly("EHLO hustpower.id.vn");
        }
    }

    @Test
    void rejectsCrlfAndNullByteInjectionBeforeOpeningSocket() {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        PowerlinkMailProperties props = new PowerlinkMailProperties(
                "smtp",
                loopbackHost,
                2525,
                "user",
                "pass",
                "no-reply@hustpower.id.vn",
                false,
                false
        );
        JdkSmtpMailSender sender = new JdkSmtpMailSender(props, FIXED_CLOCK);

        assertThatThrownBy(() -> sender.send(new MailMessage(
                "victim@sis.hust.edu.vn\r\nRCPT TO:<evil@attacker.test>",
                "Reset",
                "Body"
        ))).isInstanceOf(MailDeliveryException.class);

        assertThatThrownBy(() -> sender.send(new MailMessage(
                "victim@sis.hust.edu.vn",
                "Reset\nBcc: evil@attacker.test",
                "Body"
        ))).isInstanceOf(MailDeliveryException.class);

        assertThatThrownBy(() -> sender.send(new MailMessage(
                "victim@sis.hust.edu.vn\0",
                "Reset",
                "Body"
        ))).isInstanceOf(MailDeliveryException.class);
    }

    @Test
    void rejectsTruncatedMultilineEhloResponseOnPrematureEof()
            throws IOException, InterruptedException, ExecutionException, TimeoutException {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            CompletableFuture<List<String>> transcriptFuture = CompletableFuture.supplyAsync(
                    () -> acceptTruncatedMultilineEhloSession(server),
                    MOCK_SMTP_EXECUTOR
            );

            PowerlinkMailProperties props = new PowerlinkMailProperties(
                    "smtp",
                    loopbackHost,
                    server.getLocalPort(),
                    "",
                    "",
                    "no-reply@hustpower.id.vn",
                    false,
                    false,
                    2000L,
                    2000L
            );
            JdkSmtpMailSender sender = new JdkSmtpMailSender(props, FIXED_CLOCK);

            assertThatThrownBy(() -> sender.send(new MailMessage("student@sis.hust.edu.vn", "Reset", "Body")))
                    .isInstanceOf(MailDeliveryException.class)
                    .hasMessageContaining("closed connection unexpectedly");

            List<String> commands = transcriptFuture.get(5L, TimeUnit.SECONDS);
            assertThat(commands).containsExactly("EHLO hustpower.id.vn");
        }
    }

    @Test
    void succeedsWhenPeerClosesSocketDuringQuitAfterDataAccepted()
            throws IOException, InterruptedException, ExecutionException, TimeoutException {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            CompletableFuture<List<String>> transcriptFuture = CompletableFuture.supplyAsync(
                    () -> acceptQuitWithoutByeSession(server),
                    MOCK_SMTP_EXECUTOR
            );

            PowerlinkMailProperties props = new PowerlinkMailProperties(
                    "smtp",
                    loopbackHost,
                    server.getLocalPort(),
                    "",
                    "",
                    "no-reply@hustpower.id.vn",
                    false,
                    false,
                    2000L,
                    2000L
            );
            JdkSmtpMailSender sender = new JdkSmtpMailSender(props, FIXED_CLOCK);

            sender.send(new MailMessage("student@sis.hust.edu.vn", "Reset", "Verification code: ABCD2345"));

            List<String> commands = transcriptFuture.get(5L, TimeUnit.SECONDS);
            assertThat(commands).contains("DATA", "QUIT");
        }
    }

    @Test
    void rejectsOutOfRangeSmtpPortWithMailDeliveryException() {
        String loopbackHost = InetAddress.getLoopbackAddress().getHostAddress();
        PowerlinkMailProperties outOfRangeProps = new PowerlinkMailProperties(
                "smtp",
                loopbackHost,
                65_536,
                "",
                "",
                "no-reply@hustpower.id.vn",
                false,
                false
        );
        JdkSmtpMailSender sender = new JdkSmtpMailSender(outOfRangeProps, FIXED_CLOCK);

        assertThatThrownBy(() -> sender.send(new MailMessage("student@sis.hust.edu.vn", "Reset", "Body")))
                .isInstanceOf(MailDeliveryException.class)
                .hasMessageContaining("1 and 65535");

        PowerlinkMailProperties fallbackPlainProps = new PowerlinkMailProperties(
                "smtp", loopbackHost, -1, "", "", "no-reply@hustpower.id.vn", true, false
        );
        PowerlinkMailProperties fallbackTlsProps = new PowerlinkMailProperties(
                "smtp", loopbackHost, 0, "", "", "no-reply@hustpower.id.vn", false, true
        );
        assertThat(fallbackPlainProps.effectiveSmtpPort()).isEqualTo(587);
        assertThat(fallbackTlsProps.effectiveSmtpPort()).isEqualTo(465);
    }

    private static List<String> acceptAuthPlainSession(ServerSocket server) {
        List<String> lines = new ArrayList<>();
        try (Socket client = server.accept();
                BufferedReader in = new BufferedReader(
                        new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                BufferedWriter out = new BufferedWriter(
                        new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8))) {
            writeSmtp(out, "220 mock-smtp.local ESMTP");
            lines.add(in.readLine());
            writeSmtp(out, "250-mock-smtp.local\r\n250 AUTH PLAIN LOGIN");

            lines.add(in.readLine());
            writeSmtp(out, "235 Authentication successful");

            lines.add(in.readLine());
            writeSmtp(out, "250 OK");

            lines.add(in.readLine());
            writeSmtp(out, "250 OK");

            lines.add(in.readLine());
            writeSmtp(out, "354 End data with <CR><LF>.<CR><LF>");

            readDataLines(in, lines);
            writeSmtp(out, "250 Queued");

            lines.add(in.readLine());
            writeSmtp(out, "221 Bye");
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        return lines;
    }

    private static List<String> acceptAuthLoginSession(ServerSocket server) {
        List<String> lines = new ArrayList<>();
        try (Socket client = server.accept();
                BufferedReader in = new BufferedReader(
                        new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                BufferedWriter out = new BufferedWriter(
                        new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8))) {
            writeSmtp(out, "220 mock-smtp.local ESMTP");
            lines.add(in.readLine());
            writeSmtp(out, "250-mock-smtp.local\r\n250 AUTH LOGIN");

            lines.add(in.readLine());
            writeSmtp(out, "334 VXNlcm5hbWU6");
            lines.add(in.readLine());
            writeSmtp(out, "334 UGFzc3dvcmQ6");
            lines.add(in.readLine());
            writeSmtp(out, "235 Authenticated");

            lines.add(in.readLine());
            writeSmtp(out, "250 OK");
            lines.add(in.readLine());
            writeSmtp(out, "250 OK");
            lines.add(in.readLine());
            writeSmtp(out, "354 Go ahead");

            readDataLines(in, new ArrayList<>());
            writeSmtp(out, "250 OK");
            lines.add(in.readLine());
            writeSmtp(out, "221 Bye");
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        return lines;
    }

    private static List<String> acceptStarttlsMissingSession(ServerSocket server) {
        List<String> commands = new ArrayList<>();
        try (Socket client = server.accept();
                BufferedReader in = new BufferedReader(
                        new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                BufferedWriter out = new BufferedWriter(
                        new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8))) {
            writeSmtp(out, "220 mock-smtp.local ESMTP");
            String ehlo = in.readLine();
            if (ehlo != null) {
                commands.add(ehlo);
                writeSmtp(out, "250-mock-smtp.local\r\n250 AUTH PLAIN");
            }
            String next = in.readLine();
            if (next != null) {
                commands.add(next);
            }
        } catch (IOException expected) {
            commands.add("CLOSED:" + expected.getClass().getSimpleName());
        }
        return commands;
    }

    private static List<String> acceptTruncatedMultilineEhloSession(ServerSocket server) {
        List<String> commands = new ArrayList<>();
        try (Socket client = server.accept();
                BufferedReader in = new BufferedReader(
                        new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                BufferedWriter out = new BufferedWriter(
                        new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8))) {
            writeSmtp(out, "220 mock-smtp.local ESMTP");
            String ehlo = in.readLine();
            if (ehlo != null) {
                commands.add(ehlo);
                // Send only a continuation line and close immediately without a terminating "250 " line.
                writeSmtp(out, "250-truncated-ehlo");
            }
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        return commands;
    }

    private static List<String> acceptQuitWithoutByeSession(ServerSocket server) {
        List<String> commands = new ArrayList<>();
        try (Socket client = server.accept();
                BufferedReader in = new BufferedReader(
                        new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                BufferedWriter out = new BufferedWriter(
                        new OutputStreamWriter(client.getOutputStream(), StandardCharsets.UTF_8))) {
            writeSmtp(out, "220 mock-smtp.local ESMTP");
            commands.add(in.readLine());
            writeSmtp(out, "250 mock-smtp.local");

            commands.add(in.readLine());
            writeSmtp(out, "250 OK");

            commands.add(in.readLine());
            writeSmtp(out, "250 OK");

            commands.add(in.readLine());
            writeSmtp(out, "354 End data with <CR><LF>.<CR><LF>");

            readDataLines(in, new ArrayList<>());
            writeSmtp(out, "250 2.0.0 OK: queued");

            commands.add(in.readLine());
            // Close socket cleanly right after reading QUIT without sending 221 Bye.
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        return commands;
    }

    private static void readDataLines(BufferedReader in, List<String> target) throws IOException {
        String dataLine = in.readLine();
        while (dataLine != null && !".".equals(dataLine)) {
            target.add(dataLine);
            dataLine = in.readLine();
        }
    }

    private static void writeSmtp(BufferedWriter out, String payload) throws IOException {
        out.write(payload);
        out.write("\r\n");
        out.flush();
    }
}
