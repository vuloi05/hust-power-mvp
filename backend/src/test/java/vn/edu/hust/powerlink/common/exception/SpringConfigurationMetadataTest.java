package vn.edu.hust.powerlink.common.exception;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.io.StringReader;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.Yaml;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class SpringConfigurationMetadataTest {

    private static final String SPRING_METADATA_RESOURCE = "META-INF/spring-configuration-metadata.json";
    private static final String ADDITIONAL_METADATA_RESOURCE =
            "META-INF/additional-spring-configuration-metadata.json";
    private static final Pattern VALUE_POWERLINK_PATTERN =
            Pattern.compile("@Value\\(\"\\$\\{(powerlink\\.[a-zA-Z0-9._-]+)(?::[^}]*)?\\}\"\\)");
    private static final Pattern SERVER_ERROR_LITERAL_PATTERN =
            Pattern.compile("server\\.error\\.[a-zA-Z0-9._-]+");

    @Test
    void allBackendYamlKeysAndPowerlinkValueKeysHaveValidNonDeprecatedMetadata() throws IOException {
        MetadataCatalog catalog = loadClasspathMetadata();
        assertThat(catalog.properties())
                .as("Generated and classpath Spring configuration metadata must not be empty")
                .containsKeys(
                        "powerlink.security.auth-secret",
                        "powerlink.time.fixed-instant",
                        "spring.web.error.whitelabel.enabled"
                );

        List<Path> yamlFiles = collectFiles(
                List.of(Path.of("src/main/resources"), Path.of("src/test/resources")),
                Set.of(".yml", ".yaml")
        );
        assertThat(yamlFiles).isNotEmpty();

        AuditReport report = auditWorkspace(catalog, yamlFiles);
        assertThat(report.forbiddenServerErrorKeys())
                .as("No YAML file may contain deprecated server.error.* keys")
                .isEmpty();
        assertThat(report.forbiddenSourceRefs())
                .as("No Java source file may reference deprecated server.error.* keys")
                .isEmpty();
        assertThat(report.missingPowerlinkKeys())
                .as("All powerlink.* YAML and @Value keys must exist in metadata")
                .isEmpty();
        assertThat(report.unknownKeys())
                .as("All backend YAML keys must match known configuration metadata")
                .isEmpty();
        assertThat(report.deprecatedKeys())
                .as("No backend YAML key may be marked deprecated in configuration metadata")
                .isEmpty();
    }

    @Test
    void validatorDetectsDeprecatedUnknownMissingPowerlinkAndSupportsListsMultiDocAndMaps() throws IOException {
        MetadataCatalog catalog = loadClasspathMetadata();
        String syntheticYaml = """
                spring:
                  flyway:
                    locations:
                      - classpath:db/migration/schema
                  jpa:
                    properties:
                      hibernate.format_sql: true
                  unknown-nested:
                    key: value
                ---
                server:
                  error:
                    whitelabel:
                      enabled: false
                powerlink:
                  unmapped-custom: true
                """;
        Set<String> flattened = flattenYamlKeys(new StringReader(syntheticYaml));
        assertThat(flattened).contains(
                "spring.flyway.locations",
                "spring.jpa.properties.hibernate.format_sql",
                "spring.unknown-nested.key",
                "server.error.whitelabel.enabled",
                "powerlink.unmapped-custom"
        );

        YamlValidationResult result = validateYamlKeys(catalog, Path.of("synthetic.yml"), flattened);
        assertThat(result.forbiddenServerErrorKeys())
                .containsExactly("synthetic.yml -> server.error.whitelabel.enabled");
        assertThat(result.deprecatedKeys())
                .anySatisfy(msg -> assertThat(msg).contains("server.error.whitelabel.enabled"));
        assertThat(result.unknownKeys())
                .contains("synthetic.yml -> spring.unknown-nested.key", "synthetic.yml -> powerlink.unmapped-custom")
                .doesNotContain(
                        "synthetic.yml -> spring.flyway.locations",
                        "synthetic.yml -> spring.jpa.properties.hibernate.format_sql"
                );
        assertThat(result.missingPowerlinkKeys())
                .containsExactly("synthetic.yml -> powerlink.unmapped-custom");
    }

    private static AuditReport auditWorkspace(MetadataCatalog catalog, List<Path> yamlFiles) throws IOException {
        List<String> unknownKeys = new ArrayList<>();
        List<String> deprecatedKeys = new ArrayList<>();
        List<String> forbiddenServerErrorKeys = new ArrayList<>();
        List<String> missingPowerlinkKeys = new ArrayList<>();

        for (Path yamlFile : yamlFiles) {
            Set<String> keys = flattenYamlKeys(yamlFile);
            YamlValidationResult yamlResult = validateYamlKeys(catalog, yamlFile, keys);
            unknownKeys.addAll(yamlResult.unknownKeys());
            deprecatedKeys.addAll(yamlResult.deprecatedKeys());
            forbiddenServerErrorKeys.addAll(yamlResult.forbiddenServerErrorKeys());
            missingPowerlinkKeys.addAll(yamlResult.missingPowerlinkKeys());
        }

        List<Path> javaFiles = collectFiles(
                List.of(Path.of("src/main/java"), Path.of("src/test/java")),
                Set.of(".java")
        );
        List<String> forbiddenSourceRefs = new ArrayList<>();
        for (Path javaFile : javaFiles) {
            String normalizedPath = javaFile.toString().replace('\\', '/');
            if (normalizedPath.endsWith("/SpringConfigurationMetadataTest.java")) {
                continue;
            }
            String content = Files.readString(javaFile, StandardCharsets.UTF_8);
            Matcher serverErrMatcher = SERVER_ERROR_LITERAL_PATTERN.matcher(content);
            if (serverErrMatcher.find()) {
                forbiddenSourceRefs.add(javaFile + " -> " + serverErrMatcher.group());
            }
            if (normalizedPath.contains("src/main/java/")) {
                Matcher valueMatcher = VALUE_POWERLINK_PATTERN.matcher(content);
                while (valueMatcher.find()) {
                    String propKey = valueMatcher.group(1);
                    if (catalog.resolve(propKey) == null) {
                        missingPowerlinkKeys.add(javaFile + " (@Value) -> " + propKey);
                    }
                }
            }
        }

        return new AuditReport(
                unknownKeys,
                deprecatedKeys,
                forbiddenServerErrorKeys,
                forbiddenSourceRefs,
                missingPowerlinkKeys
        );
    }

    private static YamlValidationResult validateYamlKeys(
            MetadataCatalog catalog,
            Path yamlFile,
            Set<String> keys
    ) {
        List<String> unknownKeys = new ArrayList<>();
        List<String> deprecatedKeys = new ArrayList<>();
        List<String> forbiddenServerErrorKeys = new ArrayList<>();
        List<String> missingPowerlinkKeys = new ArrayList<>();

        for (String key : keys) {
            if ("server.error".equals(key) || key.startsWith("server.error.")) {
                forbiddenServerErrorKeys.add(yamlFile + " -> " + key);
            }
            MetadataMatch match = catalog.resolve(key);
            if (match == null) {
                unknownKeys.add(yamlFile + " -> " + key);
                if (key.startsWith("powerlink.")) {
                    missingPowerlinkKeys.add(yamlFile + " -> " + key);
                }
            } else if (match.deprecated()) {
                deprecatedKeys.add(yamlFile + " -> " + key
                        + (match.replacement() == null ? "" : " (replacement: " + match.replacement() + ")"));
            }
        }
        return new YamlValidationResult(
                unknownKeys,
                deprecatedKeys,
                forbiddenServerErrorKeys,
                missingPowerlinkKeys
        );
    }

    private static MetadataCatalog loadClasspathMetadata() throws IOException {
        JsonMapper mapper = JsonMapper.builder().build();
        Map<String, PropertyEntry> properties = new ConcurrentHashMap<>();
        ClassLoader classLoader = Thread.currentThread().getContextClassLoader();
        for (String resource : List.of(SPRING_METADATA_RESOURCE, ADDITIONAL_METADATA_RESOURCE)) {
            Enumeration<URL> urls = classLoader.getResources(resource);
            while (urls.hasMoreElements()) {
                URL url = urls.nextElement();
                try (InputStream is = url.openStream()) {
                    JsonNode root = mapper.readTree(is);
                    JsonNode propsNode = root.get("properties");
                    if (propsNode == null || !propsNode.isArray()) {
                        continue;
                    }
                    for (JsonNode prop : propsNode) {
                        String name = textOrNull(prop.get("name"));
                        if (name == null || name.isBlank()) {
                            continue;
                        }
                        String type = textOrNull(prop.get("type"));
                        JsonNode deprecationNode = prop.get("deprecation");
                        boolean deprecated = prop.path("deprecated").asBoolean(false)
                                || (deprecationNode != null && !deprecationNode.isNull());
                        String replacement = deprecationNode == null
                                ? null
                                : textOrNull(deprecationNode.get("replacement"));
                        PropertyEntry incoming = new PropertyEntry(name, type, deprecated, replacement);
                        properties.merge(name, incoming, (existing, next) -> existing.merge(next));
                    }
                }
            }
        }
        return new MetadataCatalog(properties);
    }

    private static String textOrNull(JsonNode node) {
        return node == null || node.isNull() ? null : node.asString();
    }

    private static List<Path> collectFiles(List<Path> roots, Set<String> extensions) throws IOException {
        List<Path> results = new ArrayList<>();
        for (Path root : roots) {
            if (!Files.exists(root)) {
                continue;
            }
            try (Stream<Path> stream = Files.walk(root)) {
                stream.filter(Files::isRegularFile)
                        .filter(path -> hasExtension(path, extensions))
                        .sorted()
                        .forEach(results::add);
            }
        }
        return results;
    }

    private static boolean hasExtension(Path path, Set<String> extensions) {
        Path fileName = path.getFileName();
        if (fileName == null) {
            return false;
        }
        String name = fileName.toString().toLowerCase(Locale.ROOT);
        return extensions.stream().anyMatch(name::endsWith);
    }

    private static Set<String> flattenYamlKeys(Path yamlFile) throws IOException {
        try (Reader reader = new InputStreamReader(Files.newInputStream(yamlFile), StandardCharsets.UTF_8)) {
            return flattenYamlKeys(reader);
        }
    }

    private static Set<String> flattenYamlKeys(Reader reader) {
        Set<String> keys = new LinkedHashSet<>();
        Yaml yaml = new Yaml();
        for (Object doc : yaml.loadAll(reader)) {
            if (doc instanceof Map<?, ?> map) {
                collectMapKeys("", map, keys);
            }
        }
        return keys;
    }

    private static void collectMapKeys(String prefix, Map<?, ?> map, Set<String> keys) {
        for (Map.Entry<?, ?> entry : map.entrySet()) {
            if (entry.getKey() == null) {
                continue;
            }
            String segment = String.valueOf(entry.getKey());
            String fullKey = prefix.isEmpty() ? segment : prefix + "." + segment;
            Object value = entry.getValue();
            if (value instanceof Map<?, ?> nestedMap && !nestedMap.isEmpty()) {
                collectMapKeys(fullKey, nestedMap, keys);
            } else if (value instanceof List<?> list) {
                boolean hasNestedMap = false;
                for (Object item : list) {
                    if (item instanceof Map<?, ?> itemMap && !itemMap.isEmpty()) {
                        hasNestedMap = true;
                        collectMapKeys(fullKey, itemMap, keys);
                    }
                }
                if (!hasNestedMap) {
                    keys.add(fullKey);
                }
            } else {
                keys.add(fullKey);
            }
        }
    }

    private static String toKebabCase(String raw) {
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (Character.isUpperCase(ch)) {
                if (i > 0 && raw.charAt(i - 1) != '-' && raw.charAt(i - 1) != '.') {
                    sb.append('-');
                }
                sb.append(Character.toLowerCase(ch));
            } else if (ch == '_') {
                sb.append('-');
            } else {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    private record AuditReport(
            List<String> unknownKeys,
            List<String> deprecatedKeys,
            List<String> forbiddenServerErrorKeys,
            List<String> forbiddenSourceRefs,
            List<String> missingPowerlinkKeys
    ) {
    }

    private record YamlValidationResult(
            List<String> unknownKeys,
            List<String> deprecatedKeys,
            List<String> forbiddenServerErrorKeys,
            List<String> missingPowerlinkKeys
    ) {
    }

    private record MetadataMatch(boolean deprecated, String replacement) {
    }

    private record PropertyEntry(String name, String type, boolean deprecated, String replacement) {

        boolean isMapType() {
            return type != null && (type.startsWith("java.util.Map") || "java.util.Properties".equals(type));
        }

        PropertyEntry merge(PropertyEntry other) {
            String mergedType = this.type != null ? this.type : other.type;
            boolean mergedDeprecated = this.deprecated || other.deprecated;
            String mergedReplacement = this.replacement != null ? this.replacement : other.replacement;
            return new PropertyEntry(name, mergedType, mergedDeprecated, mergedReplacement);
        }
    }

    private record MetadataCatalog(Map<String, PropertyEntry> properties) {

        MetadataMatch resolve(String key) {
            PropertyEntry exact = lookup(key);
            if (exact != null) {
                return new MetadataMatch(exact.deprecated(), exact.replacement());
            }
            int dot = key.lastIndexOf('.');
            while (dot > 0) {
                String prefix = key.substring(0, dot);
                PropertyEntry prefixEntry = lookup(prefix);
                if (prefixEntry != null && prefixEntry.isMapType()) {
                    return new MetadataMatch(prefixEntry.deprecated(), prefixEntry.replacement());
                }
                dot = key.lastIndexOf('.', dot - 1);
            }
            return null;
        }

        private PropertyEntry lookup(String key) {
            PropertyEntry direct = properties.get(key);
            return direct != null ? direct : properties.get(toKebabCase(key));
        }
    }
}
