package vn.edu.hust.powerlink.mail;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import javax.net.SocketFactory;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import vn.edu.hust.powerlink.config.PowerlinkMailProperties;

@Component
public class JdkSmtpMailSender implements MailSender {

    private static final Logger log = LoggerFactory.getLogger(JdkSmtpMailSender.class);
    private static final String CRLF = "\r\n";
    private static final byte[] CRLF_BYTES = new byte[]{'\r', '\n'};
    private static final String SPACE = " ";
    private static final String DEFAULT_EHLO_HOST = "localhost";
    private static final String CAPABILITY_STARTTLS = "STARTTLS";
    private static final String CAPABILITY_AUTH = "AUTH";
    private static final String AUTH_PLAIN = "PLAIN";
    private static final String AUTH_LOGIN = "LOGIN";
    private static final String HTTPS_ENDPOINT_ALGORITHM = "HTTPS";
    private static final String COMMAND_EHLO_PREFIX = "EHLO ";
    private static final String COMMAND_STARTTLS = "STARTTLS";
    private static final String COMMAND_DATA = "DATA";
    private static final String COMMAND_QUIT = "QUIT";
    private static final String END_OF_DATA_MARKER = "\r\n.\r\n";

    private static final int CODE_READY = 220;
    private static final int CODE_OK = 250;
    private static final int CODE_USER_NOT_LOCAL_WILL_FORWARD = 251;
    private static final int CODE_AUTH_SUCCESS = 235;
    private static final int CODE_AUTH_CONTINUE = 334;
    private static final int CODE_DATA_INPUT = 354;
    private static final int MIME_LINE_LENGTH = 76;
    private static final int MAX_RESPONSE_LINE_BYTES = 4096;
    private static final int MAX_RESPONSE_LINES = 64;
    private static final int MIN_SMTP_PORT = 1;
    private static final int MAX_SMTP_PORT = 65_535;
    private static final String PROD_PROFILE = "prod";

    private final PowerlinkMailProperties properties;
    private final Clock clock;
    private final Environment environment;
    private final SocketFactory socketFactory;
    private final SSLSocketFactory sslSocketFactory;
    private final boolean enforceEndpointIdentification;

    public JdkSmtpMailSender(PowerlinkMailProperties properties, Clock clock) {
        this(
                properties,
                clock,
                null,
                SocketFactory.getDefault(),
                (SSLSocketFactory) SSLSocketFactory.getDefault(),
                true
        );
    }

    @Autowired
    public JdkSmtpMailSender(PowerlinkMailProperties properties, Clock clock, Environment environment) {
        this(
                properties,
                clock,
                environment,
                SocketFactory.getDefault(),
                (SSLSocketFactory) SSLSocketFactory.getDefault(),
                true
        );
    }

    JdkSmtpMailSender(
            PowerlinkMailProperties properties,
            Clock clock,
            SocketFactory socketFactory,
            SSLSocketFactory sslSocketFactory,
            boolean enforceEndpointIdentification
    ) {
        this(properties, clock, null, socketFactory, sslSocketFactory, enforceEndpointIdentification);
    }

    JdkSmtpMailSender(
            PowerlinkMailProperties properties,
            Clock clock,
            Environment environment,
            SocketFactory socketFactory,
            SSLSocketFactory sslSocketFactory,
            boolean enforceEndpointIdentification
    ) {
        this.properties = properties;
        this.clock = clock;
        this.environment = environment;
        this.socketFactory = socketFactory;
        this.sslSocketFactory = sslSocketFactory;
        this.enforceEndpointIdentification = enforceEndpointIdentification;
    }

    @Override
    public void send(MailMessage message) {
        if (message == null || message.textBody() == null) {
            throw new MailDeliveryException("Mail message and body must not be null.");
        }
        String host = properties.effectiveSmtpHost();
        if (host.isBlank()) {
            throw new MailDeliveryException("SMTP host is not configured.");
        }
        rejectControlChars(host, "smtpHost");

        String fromAddress = sanitizeEmailAddress(properties.effectiveSmtpFrom(), "smtpFrom");
        String toAddress = sanitizeEmailAddress(message.toEmail(), "toEmail");
        String subject = rejectControlChars(message.subject(), "subject");
        if (subject.isBlank()) {
            throw new MailDeliveryException("Mail subject must not be blank.");
        }

        String username = properties.smtpUsername() == null ? "" : properties.smtpUsername().trim();
        String password = properties.smtpPassword() == null ? "" : properties.smtpPassword();
        if (!username.isEmpty()) {
            rejectControlChars(username, "smtpUsername");
        }
        if (password.indexOf('\0') >= 0) {
            throw new MailDeliveryException("SMTP password contains invalid control characters.");
        }
        if (environment != null
                && environment.matchesProfiles(PROD_PROFILE)
                && !properties.smtpTls()
                && !properties.smtpStarttls()
                && !username.isEmpty()
                && !password.isEmpty()) {
            throw new MailDeliveryException("Refusing plaintext authenticated SMTP in prod profile.");
        }

        int port = properties.effectiveSmtpPort();
        if (port < MIN_SMTP_PORT || port > MAX_SMTP_PORT) {
            throw new MailDeliveryException("SMTP port must be between 1 and 65535.");
        }
        int connectTimeoutMs = properties.effectiveConnectTimeoutMs();
        int readTimeoutMs = properties.effectiveReadTimeoutMs();
        String ehloHost = resolveEhloHost(fromAddress);

        try {
            if (properties.smtpTls()) {
                sendOverImplicitTls(
                        host, port, connectTimeoutMs, readTimeoutMs,
                        ehloHost, username, password, fromAddress, toAddress, subject, message.textBody()
                );
                return;
            }
            sendOverPlainOrStarttls(
                    host, port, connectTimeoutMs, readTimeoutMs,
                    ehloHost, username, password, fromAddress, toAddress, subject, message.textBody()
            );
        } catch (MailDeliveryException ex) {
            throw ex;
        } catch (IOException ex) {
            throw new MailDeliveryException("SMTP delivery failed due to I/O error.", ex);
        }
    }

    private void sendOverImplicitTls(
            String host,
            int port,
            int connectTimeoutMs,
            int readTimeoutMs,
            String ehloHost,
            String username,
            String password,
            String fromAddress,
            String toAddress,
            String subject,
            String textBody
    ) throws IOException {
        try (Socket socket = sslSocketFactory.createSocket()) {
            socket.connect(new InetSocketAddress(host, port), connectTimeoutMs);
            socket.setSoTimeout(readTimeoutMs);
            configureAndHandshakeIfSsl(socket);
            expectCode(readResponse(socket), CODE_READY, "SMTP TLS greeting");
            SmtpResponse ehloResponse = sendEhlo(socket, ehloHost);
            completeMailTransaction(
                    socket, ehloResponse, username, password, fromAddress, toAddress, subject, textBody
            );
        }
    }

    private void sendOverPlainOrStarttls(
            String host,
            int port,
            int connectTimeoutMs,
            int readTimeoutMs,
            String ehloHost,
            String username,
            String password,
            String fromAddress,
            String toAddress,
            String subject,
            String textBody
    ) throws IOException {
        try (Socket baseSocket = socketFactory.createSocket()) {
            baseSocket.connect(new InetSocketAddress(host, port), connectTimeoutMs);
            baseSocket.setSoTimeout(readTimeoutMs);
            expectCode(readResponse(baseSocket), CODE_READY, "SMTP greeting");
            SmtpResponse ehloResponse = sendEhlo(baseSocket, ehloHost);

            if (properties.smtpStarttls()) {
                if (!hasCapability(ehloResponse.lines(), CAPABILITY_STARTTLS)) {
                    throw new MailDeliveryException(
                            "SMTP server does not advertise STARTTLS; refusing plaintext downgrade."
                    );
                }
                sendCommandExpect(baseSocket, COMMAND_STARTTLS, CODE_READY);
                try (Socket upgraded = sslSocketFactory.createSocket(baseSocket, host, port, true)) {
                    if (!(upgraded instanceof SSLSocket)) {
                        throw new MailDeliveryException(
                                "SSLSocketFactory did not return an SSLSocket during STARTTLS."
                        );
                    }
                    upgraded.setSoTimeout(readTimeoutMs);
                    configureAndHandshakeIfSsl(upgraded);
                    SmtpResponse tlsEhlo = sendEhlo(upgraded, ehloHost);
                    completeMailTransaction(
                            upgraded, tlsEhlo, username, password, fromAddress, toAddress, subject, textBody
                    );
                }
                return;
            }

            completeMailTransaction(
                    baseSocket, ehloResponse, username, password, fromAddress, toAddress, subject, textBody
            );
        }
    }

    private void configureAndHandshakeIfSsl(Socket socket) throws IOException {
        if (socket instanceof SSLSocket) {
            SSLSocket sslSocket = (SSLSocket) socket;
            if (enforceEndpointIdentification) {
                SSLParameters params = sslSocket.getSSLParameters();
                params.setEndpointIdentificationAlgorithm(HTTPS_ENDPOINT_ALGORITHM);
                sslSocket.setSSLParameters(params);
            }
            sslSocket.startHandshake();
        }
    }

    private void completeMailTransaction(
            Socket socket,
            SmtpResponse ehloResponse,
            String username,
            String password,
            String fromAddress,
            String toAddress,
            String subject,
            String textBody
    ) throws IOException {
        authenticateIfConfigured(socket, ehloResponse.lines(), username, password);
        sendCommandExpect(socket, "MAIL FROM:<" + fromAddress + ">", CODE_OK);
        SmtpResponse rcptResponse = sendCommand(socket, "RCPT TO:<" + toAddress + ">");
        if (rcptResponse.code() != CODE_OK && rcptResponse.code() != CODE_USER_NOT_LOCAL_WILL_FORWARD) {
            throw new MailDeliveryException(
                    "SMTP server rejected RCPT TO with status " + rcptResponse.code() + "."
            );
        }
        sendCommandExpect(socket, COMMAND_DATA, CODE_DATA_INPUT);
        byte[] payload = buildMimePayload(fromAddress, toAddress, subject, textBody);
        writeBytes(socket.getOutputStream(), payload);
        expectCode(readResponse(socket), CODE_OK, "SMTP DATA termination");
        try {
            writeLine(socket, COMMAND_QUIT);
            readResponse(socket);
        } catch (IOException | MailDeliveryException ignore) {
            // Once DATA returns 250 OK, mail is already queued; do not fail if peer closes without 221 Bye.
            log.debug("Ignoring peer close during SMTP QUIT: {}", ignore.getClass().getSimpleName());
        }
    }

    private void authenticateIfConfigured(
            Socket socket,
            List<String> ehloLines,
            String username,
            String password
    ) throws IOException {
        if (username.isEmpty() || password.isEmpty()) {
            return;
        }
        Set<String> authMechanisms = parseAuthMechanisms(ehloLines);
        if (authMechanisms.contains(AUTH_PLAIN)) {
            String rawCreds = "\0" + username + "\0" + password;
            String encoded = Base64.getEncoder().encodeToString(rawCreds.getBytes(StandardCharsets.UTF_8));
            sendCommandExpect(socket, "AUTH PLAIN " + encoded, CODE_AUTH_SUCCESS);
            return;
        }
        if (authMechanisms.contains(AUTH_LOGIN)) {
            sendCommandExpect(socket, "AUTH LOGIN", CODE_AUTH_CONTINUE);
            String encodedUser = Base64.getEncoder().encodeToString(username.getBytes(StandardCharsets.UTF_8));
            String encodedPass = Base64.getEncoder().encodeToString(password.getBytes(StandardCharsets.UTF_8));
            sendCommandExpect(socket, encodedUser, CODE_AUTH_CONTINUE);
            sendCommandExpect(socket, encodedPass, CODE_AUTH_SUCCESS);
            return;
        }
        throw new MailDeliveryException("SMTP server does not advertise AUTH PLAIN or AUTH LOGIN.");
    }

    private byte[] buildMimePayload(
            String fromAddress,
            String toAddress,
            String subject,
            String textBody
    ) {
        String encodedSubject = "=?UTF-8?B?"
                + Base64.getEncoder().encodeToString(subject.getBytes(StandardCharsets.UTF_8))
                + "?=";
        String dateHeader = DateTimeFormatter.RFC_1123_DATE_TIME.format(
                ZonedDateTime.ofInstant(Instant.now(clock), ZoneOffset.UTC)
        );
        String messageDomain = resolveEhloHost(fromAddress);
        String messageId = "<" + UUID.randomUUID() + "@" + messageDomain + ">";
        String base64Body = Base64.getMimeEncoder(MIME_LINE_LENGTH, CRLF_BYTES)
                .encodeToString(textBody.getBytes(StandardCharsets.UTF_8));

        StringBuilder sb = new StringBuilder(512);
        sb.append("From: <").append(fromAddress).append('>').append(CRLF);
        sb.append("To: <").append(toAddress).append('>').append(CRLF);
        sb.append("Subject: ").append(encodedSubject).append(CRLF);
        sb.append("Date: ").append(dateHeader).append(CRLF);
        sb.append("Message-ID: ").append(messageId).append(CRLF);
        sb.append("MIME-Version: 1.0").append(CRLF);
        sb.append("Content-Type: text/plain; charset=UTF-8").append(CRLF);
        sb.append("Content-Transfer-Encoding: base64").append(CRLF);
        sb.append(CRLF);
        sb.append(applyDotStuffing(base64Body));
        sb.append(END_OF_DATA_MARKER);
        return sb.toString().getBytes(StandardCharsets.US_ASCII);
    }

    private static String applyDotStuffing(String body) {
        if (body.isEmpty()) {
            return body;
        }
        String[] lines = body.split(CRLF, -1);
        StringBuilder stuffed = new StringBuilder(body.length() + 16);
        for (int i = 0; i < lines.length; i++) {
            if (i > 0) {
                stuffed.append(CRLF);
            }
            String line = lines[i];
            if (line.startsWith(".")) {
                stuffed.append('.');
            }
            stuffed.append(line);
        }
        return stuffed.toString();
    }

    private static SmtpResponse sendEhlo(Socket socket, String ehloHost) throws IOException {
        return sendCommandExpect(socket, COMMAND_EHLO_PREFIX + ehloHost, CODE_OK);
    }

    private static SmtpResponse sendCommandExpect(
            Socket socket,
            String command,
            int expectedCode
    ) throws IOException {
        SmtpResponse response = sendCommand(socket, command);
        expectCode(response, expectedCode, command);
        return response;
    }

    private static SmtpResponse sendCommand(Socket socket, String command) throws IOException {
        writeLine(socket, command);
        return readResponse(socket);
    }

    private static void writeLine(Socket socket, String line) throws IOException {
        writeBytes(socket.getOutputStream(), (line + CRLF).getBytes(StandardCharsets.UTF_8));
    }

    private static void writeBytes(OutputStream out, byte[] bytes) throws IOException {
        out.write(bytes);
        out.flush();
    }

    private static SmtpResponse readResponse(Socket socket) throws IOException {
        List<String> lines = new ArrayList<>();
        int expectedCode = -1;
        boolean completed = false;
        String line = readSmtpLine(socket.getInputStream());
        while (line != null) {
            if (line.length() < 3) {
                throw new MailDeliveryException("Malformed SMTP server response line.");
            }
            int code = parseStatusCode(line);
            if (expectedCode == -1) {
                expectedCode = code;
            } else if (code != expectedCode) {
                throw new MailDeliveryException("Inconsistent SMTP multiline response codes.");
            }
            lines.add(line);
            if (line.length() == 3 || line.charAt(3) == ' ') {
                completed = true;
                break;
            }
            if (line.charAt(3) != '-') {
                throw new MailDeliveryException("Unexpected SMTP multiline separator.");
            }
            if (lines.size() >= MAX_RESPONSE_LINES) {
                throw new MailDeliveryException("SMTP response exceeded maximum allowed lines.");
            }
            line = readSmtpLine(socket.getInputStream());
        }
        if (expectedCode == -1 || !completed) {
            throw new MailDeliveryException("SMTP server closed connection unexpectedly.");
        }
        return new SmtpResponse(expectedCode, List.copyOf(lines));
    }

    private static String readSmtpLine(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream(128);
        int byteRead = in.read();
        if (byteRead == -1) {
            return null;
        }
        while (byteRead != -1) {
            if (byteRead == '\n') {
                break;
            }
            if (buffer.size() >= MAX_RESPONSE_LINE_BYTES) {
                throw new MailDeliveryException("SMTP response line exceeded maximum length.");
            }
            buffer.write(byteRead);
            byteRead = in.read();
        }
        byte[] bytes = buffer.toByteArray();
        int len = bytes.length;
        if (len > 0 && bytes[len - 1] == '\r') {
            len--;
        }
        return new String(bytes, 0, len, StandardCharsets.UTF_8);
    }

    private static int parseStatusCode(String line) {
        try {
            return Integer.parseInt(line.substring(0, 3));
        } catch (NumberFormatException ex) {
            throw new MailDeliveryException("Non-numeric SMTP status code.", ex);
        }
    }

    private static void expectCode(SmtpResponse response, int expectedCode, String stage) {
        if (response.code() != expectedCode) {
            throw new MailDeliveryException(
                    "SMTP failure during " + stage + ": expected " + expectedCode + " but got " + response.code()
            );
        }
    }

    private static boolean hasCapability(List<String> ehloLines, String capability) {
        for (String line : ehloLines) {
            String body = line.length() > 4 ? line.substring(4).trim() : "";
            String[] tokens = body.split("\\s+");
            if (tokens.length > 0 && capability.equalsIgnoreCase(tokens[0])) {
                return true;
            }
        }
        return false;
    }

    private static Set<String> parseAuthMechanisms(List<String> ehloLines) {
        Set<String> mechanisms = new HashSet<>();
        for (String line : ehloLines) {
            String body = line.length() > 4 ? line.substring(4).trim() : "";
            String[] tokens = body.split("\\s+");
            if (tokens.length > 1 && CAPABILITY_AUTH.equalsIgnoreCase(tokens[0])) {
                for (int i = 1; i < tokens.length; i++) {
                    mechanisms.add(tokens[i].toUpperCase(Locale.ROOT));
                }
            }
        }
        return mechanisms;
    }

    private static String sanitizeEmailAddress(String rawAddress, String fieldName) {
        String value = rejectControlChars(rawAddress, fieldName).trim();
        int atIndex = value.indexOf('@');
        if (value.isEmpty()
                || atIndex <= 0
                || atIndex != value.lastIndexOf('@')
                || atIndex >= value.length() - 1
                || value.indexOf('<') >= 0
                || value.indexOf('>') >= 0) {
            throw new MailDeliveryException("Invalid email address for " + fieldName + ".");
        }
        for (int i = 0; i < value.length(); i++) {
            if (Character.isWhitespace(value.charAt(i))) {
                throw new MailDeliveryException("Whitespace is not allowed in " + fieldName + ".");
            }
        }
        return value;
    }

    private static String rejectControlChars(String value, String fieldName) {
        if (value == null) {
            throw new MailDeliveryException(fieldName + " must not be null.");
        }
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch == '\r' || ch == '\n' || ch == '\0') {
                throw new MailDeliveryException(fieldName + " contains prohibited control characters.");
            }
        }
        return value;
    }

    private static String resolveEhloHost(String fromAddress) {
        int atIndex = fromAddress.indexOf('@');
        if (atIndex > 0 && atIndex < fromAddress.length() - 1) {
            String domain = fromAddress.substring(atIndex + 1).trim();
            if (!domain.isEmpty() && domain.indexOf(SPACE) < 0) {
                return domain;
            }
        }
        return DEFAULT_EHLO_HOST;
    }

    private record SmtpResponse(int code, List<String> lines) {
    }
}
