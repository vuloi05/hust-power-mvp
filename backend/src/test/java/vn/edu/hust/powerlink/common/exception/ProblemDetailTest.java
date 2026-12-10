package vn.edu.hust.powerlink.common.exception;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.ServletException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.io.IOException;
import java.net.URI;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.json.ProblemDetailJacksonMixin;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import vn.edu.hust.powerlink.common.validation.StudentCode;
import vn.edu.hust.powerlink.security.SecurityHeaders;

class ProblemDetailTest {

    private static final Clock FIXED_CLOCK =
            Clock.fixed(Instant.parse("2026-12-01T08:15:00Z"), ZoneOffset.UTC);

    private ProblemResponseWriter writer;
    private JsonMapper jsonMapper;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        jsonMapper = JsonMapper.builder()
                .addMixIn(ProblemDetail.class, ProblemDetailJacksonMixin.class)
                .build();
        writer = new ProblemResponseWriter(
                FIXED_CLOCK,
                jsonMapper
        );
        mockMvc = MockMvcBuilders
                .standaloneSetup(new ProbeController())
                .setControllerAdvice(new GlobalExceptionHandler(writer))
                .build();
    }

    @Test
    void returnsValidationProblemDetailWithViolationsAndLocalizedMessages() throws Exception {
        mockMvc.perform(post("/test/validate")
                        .header("Accept-Language", "vi")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentCode\":\"bad!\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.timestamp").value("2026-12-01T08:15:00Z"))
                .andExpect(jsonPath("$.title").value("Dữ liệu yêu cầu không hợp lệ"))
                .andExpect(jsonPath("$.violations[0].field").value("studentCode"));

        mockMvc.perform(post("/test/validate")
                        .header("Accept-Language", "ja")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"studentCode\":\"bad!\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.title").value("リクエストの検証に失敗しました"));
    }

    @Test
    void returnsConflictProblemDetailWithSuggestedAlternativesAndLocalizedDetail() throws Exception {
        mockMvc.perform(get("/test/conflict").header("Accept-Language", "vi"))
                .andExpect(status().isConflict())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("OUT_OF_STOCK"))
                .andExpect(jsonPath("$.detail").value("Quầy hiện không còn đủ pin hoặc dây nối dài khả dụng."))
                .andExpect(jsonPath("$.type").value("https://hustpower.id.vn/problems/out-of-stock"))
                .andExpect(jsonPath("$.suggestedAlternatives[0].counterCode").value("TQB-T3"))
                .andExpect(jsonPath("$.suggestedAlternatives[0].availableBatteries").value(7));

        mockMvc.perform(get("/test/conflict").header("Accept-Language", "ja"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("OUT_OF_STOCK"))
                .andExpect(jsonPath("$.detail").value("選択したカウンターに十分な在庫がありません。"));
    }

    @Test
    void returnsInternalErrorWithoutLeakingSqlOrStackTrace() throws Exception {
        mockMvc.perform(get("/test/boom"))
                .andExpect(status().isInternalServerError())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"))
                .andExpect(content().string(not(containsString("jdbc:postgresql"))))
                .andExpect(content().string(not(containsString("secret_table"))));
    }

    @Test
    void logsNestedRootCauseStackTraceOnServerWithoutLeakingInProblemDetailResponse() throws Exception {
        CapturedMvcResult result = performGetAndCaptureLogs("/test/boom-nested");

        assertThat(result.status()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR.value());
        assertThat(result.contentType()).contains(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        JsonNode json = jsonMapper.readTree(result.body());
        assertThat(json.get("code").asString()).isEqualTo("INTERNAL_ERROR");
        assertThat(result.body()).doesNotContain(
                "outer-wrapper-msg",
                "SELECT secret_col",
                "ServletException",
                "SQLException",
                "at vn.edu.hust"
        );

        List<ILoggingEvent> errorEvents = result.events().stream()
                .filter(event -> Level.ERROR.equals(event.getLevel()))
                .filter(event -> event.getFormattedMessage().contains("Unhandled server exception"))
                .toList();
        assertThat(errorEvents).hasSize(1);
        ILoggingEvent errorEvent = errorEvents.getFirst();
        assertThat(errorEvent.getThrowableProxy()).isNotNull();
        String renderedThrowable = ThrowableProxyUtil.asString(errorEvent.getThrowableProxy());
        assertThat(renderedThrowable)
                .contains("ServletException")
                .contains("outer-wrapper-msg")
                .contains("ProbeController")
                .contains("Caused by:")
                .contains("SQLException")
                .contains("SELECT secret_col FROM internal_audit");
    }

    private CapturedMvcResult performGetAndCaptureLogs(String uri) throws Exception {
        if (!(LoggerFactory.getLogger(GlobalExceptionHandler.class) instanceof Logger logbackLogger)) {
            fail("Expected Logback logger");
            return new CapturedMvcResult(0, "", "", List.of());
        }
        ListAppender<ILoggingEvent> listAppender = new ListAppender<>();
        listAppender.start();
        logbackLogger.addAppender(listAppender);
        try {
            MockHttpServletResponse response = mockMvc.perform(get(uri)).andReturn().getResponse();
            String contentType = response.getContentType() == null ? "" : response.getContentType();
            return new CapturedMvcResult(
                    response.getStatus(),
                    contentType,
                    response.getContentAsString(),
                    listAppender.list
            );
        } finally {
            logbackLogger.detachAppender(listAppender);
            listAppender.stop();
        }
    }

    @Test
    void fallsBackToRootInstanceWhenRequestUriIsInvalid() {
        MockHttpServletRequest invalidUriRequest = new MockHttpServletRequest("GET", "/api/v1/rooms/invalid path");
        ProblemDetail problem = writer.buildProblemDetail(
                HttpStatus.BAD_REQUEST,
                "VALIDATION_ERROR",
                "validation-error",
                null,
                invalidUriRequest,
                List.of(),
                List.of()
        );
        assertThat(problem.getInstance()).isEqualTo(URI.create("/"));
    }

    @Test
    void returnsNotAcceptableAndUnsupportedMediaTypeAsProblemDetail() throws Exception {
        mockMvc.perform(get("/test/json-only")
                        .header(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE)
                        .header(HttpHeaders.ACCEPT_LANGUAGE, "vi"))
                .andExpect(status().isNotAcceptable())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("NOT_ACCEPTABLE"))
                .andExpect(jsonPath("$.status").value(406))
                .andExpect(jsonPath("$.title").value("Định dạng phản hồi không được hỗ trợ"));

        mockMvc.perform(post("/test/validate")
                        .contentType(MediaType.TEXT_PLAIN)
                        .header(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE)
                        .header(HttpHeaders.ACCEPT_LANGUAGE, "ja")
                        .content("plain text"))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"))
                .andExpect(jsonPath("$.status").value(415))
                .andExpect(jsonPath("$.title").value("サポートされていないメディアタイプです"));
    }

    @Test
    void returns404And405ProblemDetailDirectlyEvenUnderHtmlAcceptHeader() throws IOException {
        GlobalExceptionHandler handler = new GlobalExceptionHandler(writer);
        String legacyBasePath = "/api/v1/auth/" + "micro" + "soft";
        String legacyAuthorizePath = legacyBasePath + "/authorize";

        MockHttpServletRequest getReq = new MockHttpServletRequest("GET", legacyAuthorizePath);
        getReq.addHeader(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE);
        MockHttpServletResponse getRes = new MockHttpServletResponse();
        handler.handleNotFound(
                new NoResourceFoundException(
                        org.springframework.http.HttpMethod.GET,
                        legacyAuthorizePath,
                        legacyAuthorizePath
                ),
                getReq,
                getRes
        );
        assertThat(getRes.getStatus()).isEqualTo(404);
        assertThat(getRes.getContentType()).contains(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        JsonNode getJson = jsonMapper.readTree(getRes.getContentAsString());
        assertThat(getJson.get("code").asString()).isEqualTo("RESOURCE_NOT_FOUND");
        assertThat(getJson.get("status").asInt()).isEqualTo(404);

        MockHttpServletRequest postReq = new MockHttpServletRequest("POST", legacyBasePath);
        postReq.addHeader(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE);
        MockHttpServletResponse postRes = new MockHttpServletResponse();
        handler.handleNotFound(
                new NoHandlerFoundException("POST", legacyBasePath, new HttpHeaders()),
                postReq,
                postRes
        );
        assertThat(postRes.getStatus()).isEqualTo(404);
        assertThat(postRes.getContentType()).contains(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        JsonNode postJson = jsonMapper.readTree(postRes.getContentAsString());
        assertThat(postJson.get("code").asString()).isEqualTo("RESOURCE_NOT_FOUND");

        MockHttpServletRequest methodReq = new MockHttpServletRequest("DELETE", "/api/v1/auth/login");
        methodReq.addHeader(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE);
        MockHttpServletResponse methodRes = new MockHttpServletResponse();
        handler.handleMethodNotSupported(
                new HttpRequestMethodNotSupportedException("DELETE"),
                methodReq,
                methodRes
        );
        assertThat(methodRes.getStatus()).isEqualTo(405);
        assertThat(methodRes.getContentType()).contains(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        assertThat(methodRes.getHeader(HttpHeaders.ALLOW)).isNull();
        JsonNode methodJson = jsonMapper.readTree(methodRes.getContentAsString());
        assertThat(methodJson.get("code").asString()).isEqualTo("METHOD_NOT_ALLOWED");

        MockHttpServletRequest allowReq = new MockHttpServletRequest("DELETE", "/api/v1/auth/login");
        allowReq.addHeader(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE);
        MockHttpServletResponse allowRes = new MockHttpServletResponse();
        handler.handleMethodNotSupported(
                new HttpRequestMethodNotSupportedException("DELETE", List.of("POST", "GET")),
                allowReq,
                allowRes
        );
        assertThat(allowRes.getStatus()).isEqualTo(405);
        assertThat(allowRes.getContentType()).contains(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        assertThat(allowRes.getHeader(HttpHeaders.ALLOW)).isEqualTo("GET, POST");
        JsonNode allowJson = jsonMapper.readTree(allowRes.getContentAsString());
        assertThat(allowJson.get("code").asString()).isEqualTo("METHOD_NOT_ALLOWED");
    }

    @Test
    void returns405WithRfc9110AllowHeaderAndProblemDetailViaMockMvc() throws Exception {
        mockMvc.perform(delete("/test/validate")
                        .header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(header().string(HttpHeaders.ALLOW, "POST"))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("METHOD_NOT_ALLOWED"))
                .andExpect(jsonPath("$.status").value(405));

        String allowHeader = mockMvc.perform(delete("/test/json-only")
                        .header(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("$.code").value("METHOD_NOT_ALLOWED"))
                .andReturn()
                .getResponse()
                .getHeader(HttpHeaders.ALLOW);
        assertThat(allowHeader).isNotBlank();
        assertThat(allowHeader).contains("GET");
    }

    @Test
    void powerlinkErrorControllerWritesProblemDetailAndOwaspHeadersOnErrorDispatch() throws IOException {
        PowerlinkErrorController errorController = new PowerlinkErrorController(writer);
        MockHttpServletRequest request = new MockHttpServletRequest("TRACE", "/error");
        request.setAttribute(RequestDispatcher.ERROR_STATUS_CODE, 405);
        request.setAttribute(RequestDispatcher.ERROR_REQUEST_URI, "/api/health");
        request.addHeader(HttpHeaders.ACCEPT, MediaType.TEXT_HTML_VALUE);
        MockHttpServletResponse response = new MockHttpServletResponse();

        errorController.handleError(request, response);

        assertThat(response.getStatus()).isEqualTo(405);
        assertThat(response.getContentType()).contains(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        assertThat(response.getHeader(SecurityHeaders.HEADER_CONTENT_TYPE_OPTIONS))
                .isEqualTo(SecurityHeaders.VALUE_NOSNIFF);
        assertThat(response.getHeader(SecurityHeaders.HEADER_FRAME_OPTIONS))
                .isEqualTo(SecurityHeaders.VALUE_DENY);
        assertThat(response.getHeader(SecurityHeaders.HEADER_REFERRER_POLICY))
                .isEqualTo(SecurityHeaders.VALUE_REFERRER);
        assertThat(response.getHeader(SecurityHeaders.HEADER_PERMISSIONS_POLICY))
                .isEqualTo(SecurityHeaders.VALUE_PERMISSIONS);
        assertThat(response.getHeader(SecurityHeaders.HEADER_CSP))
                .isEqualTo(SecurityHeaders.VALUE_CSP);

        JsonNode json = jsonMapper.readTree(response.getContentAsString());
        assertThat(json.get("code").asString()).isEqualTo("METHOD_NOT_ALLOWED");
        assertThat(json.get("instance").asString()).isEqualTo("/api/health");
    }

    @Test
    void problemLocalizationProvidesDistinctCopyAcrossAllCodesAndLocales() {
        List<String> codes = List.of(
                "VALIDATION_ERROR",
                "UNAUTHORIZED_STAFF",
                "INVALID_CREDENTIALS",
                "INVALID_RESET_CODE",
                "MAIL_DELIVERY_FAILED",
                "DUPLICATE_USER",
                "FORBIDDEN_STUDENT_SCOPE",
                "FORBIDDEN_WALK_IN_DISABLED",
                "CONFLICT_WRONG_COUNTER",
                "FORBIDDEN_COUNTER_SCOPE",
                "RESOURCE_NOT_FOUND",
                "OUT_OF_STOCK",
                "NO_FREE_PORTS",
                "ACTIVE_LIMIT_REACHED",
                "HOLD_EXPIRED",
                "INVALID_STATE_TRANSITION",
                "RATE_LIMIT_EXCEEDED",
                "METHOD_NOT_ALLOWED",
                "NOT_ACCEPTABLE",
                "UNSUPPORTED_MEDIA_TYPE",
                "CURRENT_PASSWORD_INVALID",
                "PASSWORD_REUSE",
                "PASSWORD_TOO_WEAK",
                "PASSWORD_SETUP_REQUIRED",
                "EMAIL_STUDENT_CODE_MISMATCH",
                "STUDENT_CODE_CONFLICT",
                "EXTENSION_WINDOW_NOT_OPEN",
                "MEDIA_UPLOAD_NOT_CONFIGURED",
                "MEDIA_UPLOAD_FAILED",
                "PAYLOAD_TOO_LARGE",
                "INTERNAL_ERROR"
        );
        for (String lang : List.of("vi", "en", "ja")) {
            Set<String> titles = new HashSet<>();
            Set<String> details = new HashSet<>();
            for (String code : codes) {
                String title = ProblemLocalization.titleFor(code, lang);
                String detail = ProblemLocalization.detailFor(code, lang);
                assertThat(title).isNotBlank();
                assertThat(detail).isNotBlank();
                assertThat(titles.add(title)).isTrue();
                assertThat(details.add(detail)).isTrue();
            }
        }
    }

    @RestController
    @RequestMapping("/test")
    static class ProbeController {

        @GetMapping(value = "/json-only", produces = MediaType.APPLICATION_JSON_VALUE)
        MapResponse jsonOnly() {
            return new MapResponse("ok");
        }

        @PostMapping("/validate")
        String validate(@Valid @RequestBody ProbeRequest request) {
            return request.studentCode();
        }

        @GetMapping("/conflict")
        String conflict() {
            throw new ConflictException(
                    "OUT_OF_STOCK",
                    "Counter TQB-T4 currently has 0 available 100W power banks.",
                    List.of(new SuggestedAlternative(4L, "TQB-T3", "TQB", 3, 7, 5))
            );
        }

        @GetMapping("/boom")
        String boom() {
            throw new IllegalStateException("SELECT * FROM secret_table failed on jdbc:postgresql://db:5432");
        }

        @GetMapping("/boom-nested")
        String boomNested() throws ServletException {
            throw new ServletException(
                    "outer-wrapper-msg",
                    new SQLException("SELECT secret_col FROM internal_audit")
            );
        }
    }

    record CapturedMvcResult(int status, String contentType, String body, List<ILoggingEvent> events) {
        CapturedMvcResult {
            events = List.copyOf(events);
        }
    }

    record ProbeRequest(@NotBlank @StudentCode String studentCode) {
    }

    record MapResponse(String status) {
    }
}
