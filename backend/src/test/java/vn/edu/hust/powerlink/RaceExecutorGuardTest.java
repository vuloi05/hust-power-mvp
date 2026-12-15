package vn.edu.hust.powerlink;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * Guards test sources against unbounded/common-pool async primitives that break on 2-vCPU CI runners.
 *
 * <p>{@code CompletableFuture.supplyAsync} and {@code CompletableFuture.runAsync} without an explicit {@code Executor},
 * as well as {@code Collection.parallelStream()}, execute on {@code ForkJoinPool.commonPool()}, whose parallelism is
 * {@code cores - 1} (a single worker thread when {@code -XX:ActiveProcessorCount=2}).
 */
class RaceExecutorGuardTest {

    private static final Pattern ASYNC_CALL_PATTERN = Pattern.compile(
            "\\bCompletableFuture\\s*\\.\\s*(?:<[^;{}()]*>\\s*)?(supplyAsync|runAsync)\\s*\\("
    );
    private static final Pattern PARALLEL_STREAM_PATTERN =
            Pattern.compile("\\.\\s*parallelStream\\s*\\(");

    @Test
    void allTestSourcesSupplyExplicitExecutorAndAvoidParallelStream() throws IOException {
        Path testRoot = resolveTestJavaRoot();
        List<Path> javaFiles;
        try (Stream<Path> walk = Files.walk(testRoot)) {
            javaFiles = walk
                    .filter(Files::isRegularFile)
                    .filter(path -> path.toString().endsWith(".java"))
                    .sorted(Comparator.comparing((Path path) -> path.toString()))
                    .toList();
        }
        assertThat(javaFiles).isNotEmpty();

        List<String> violations = new ArrayList<>();
        for (Path file : javaFiles) {
            String source = Files.readString(file, StandardCharsets.UTF_8);
            String label = testRoot.relativize(file).toString().replace('\\', '/');
            violations.addAll(findViolations(label, source));
        }

        assertThat(violations)
                .as("All test CompletableFuture.{supplyAsync,runAsync} calls must pass an explicit Executor "
                        + "and never use .parallelStream()")
                .isEmpty();
    }

    @Test
    void scannerCatchesSingleArgSupplyAsyncAndRunAsyncEvenWithNestedCommas() {
        String sample = """
                class SampleTest {
                    void badSupply() {
                        CompletableFuture.supplyAsync(() -> helper(1, 2));
                    }
                    void badRun() {
                        CompletableFuture.runAsync(() -> doWork(a, b, c));
                    }
                    void badNestedInsideTwoArg() {
                        CompletableFuture.supplyAsync(() -> {
                            CompletableFuture.runAsync(() -> inner(1, 2));
                            return 42;
                        }, exec);
                    }
                }
                """;

        List<String> violations = findViolations("SampleTest.java", sample);
        assertThat(violations).hasSize(3);
        assertThat(violations.get(0)).contains("SampleTest.java:3").contains("supplyAsync");
        assertThat(violations.get(1)).contains("SampleTest.java:6").contains("runAsync");
        assertThat(violations.get(2)).contains("SampleTest.java:10").contains("runAsync");
    }

    @Test
    void scannerCatchesParallelStreamAndAllowsTwoArgAsyncCalls() {
        String sample = """
                class SampleTest {
                    void okCalls() {
                        CompletableFuture.supplyAsync(() -> compute(1, 2), executor);
                        CompletableFuture.runAsync(() -> {
                            int x = compute(3, 4);
                            record(x, 5);
                        }, executor);
                    }
                    long badParallel(List<String> items) {
                        return items.parallelStream().count();
                    }
                }
                """;

        List<String> violations = findViolations("SampleTest.java", sample);
        assertThat(violations).hasSize(1);
        assertThat(violations.get(0)).contains("SampleTest.java:10").contains("parallelStream()");
    }

    @Test
    void scannerIgnoresCommentsStringsCharLiteralsAndTextBlocks() {
        String sample = """
                class CleanWithLiteralsTest {
                    // CompletableFuture.supplyAsync(() -> 1);
                    /* CompletableFuture.runAsync(() -> items.parallelStream()); */
                    private static final String TEXT = "CompletableFuture.supplyAsync(() -> 1) .parallelStream()";
                    private static final char QUOTE = '"';
                    private static final String BLOCK = \"\"\"
                            CompletableFuture.supplyAsync(() -> 1);
                            list.parallelStream();
                            \"\"\";
                    void ok() {
                        CompletableFuture.supplyAsync(() -> helper("a,b", QUOTE), exec);
                    }
                }
                """;

        List<String> violations = findViolations("CleanWithLiteralsTest.java", sample);
        assertThat(violations).isEmpty();
    }

    @Test
    void scannerCatchesTypeWitnessAndGenericArgumentsAndHandlesComparisons() {
        String sample = """
                class GenericAndComparisonTest {
                    void badTypeWitnessSupply() {
                        CompletableFuture.<String>supplyAsync(() -> "x");
                    }
                    void badTypeWitnessRun() {
                        CompletableFuture.<Void>runAsync(() -> work());
                    }
                    void badGenericBuilder() {
                        CompletableFuture.supplyAsync(Helper.<String, Integer>buildSupplier());
                    }
                    void badComparison() {
                        CompletableFuture.supplyAsync(() -> a < b);
                    }
                    void badComparisonAnd() {
                        CompletableFuture.supplyAsync(() -> a < b && c > d);
                    }
                    void okCalls() {
                        CompletableFuture.<String>supplyAsync(() -> "x", exec);
                        CompletableFuture.supplyAsync(
                                Helper.<Map<String, List<Integer>>, Set<String>>buildSupplier(), exec);
                        CompletableFuture.supplyAsync(() -> a < b, exec);
                        CompletableFuture.supplyAsync(() -> a < b && c > d, exec);
                    }
                }
                """;

        List<String> violations = findViolations("GenericAndComparisonTest.java", sample);
        assertThat(violations).hasSize(5);
        assertThat(violations.get(0)).contains("GenericAndComparisonTest.java:3").contains("supplyAsync");
        assertThat(violations.get(1)).contains("GenericAndComparisonTest.java:6").contains("runAsync");
        assertThat(violations.get(2)).contains("GenericAndComparisonTest.java:9").contains("supplyAsync");
        assertThat(violations.get(3)).contains("GenericAndComparisonTest.java:12").contains("supplyAsync");
        assertThat(violations.get(4)).contains("GenericAndComparisonTest.java:15").contains("supplyAsync");
    }

    static List<String> findViolations(String fileLabel, String source) {
        String stripped = stripCommentsAndLiterals(source);
        List<String> violations = new ArrayList<>();

        Matcher asyncMatcher = ASYNC_CALL_PATTERN.matcher(stripped);
        while (asyncMatcher.find()) {
            int openParenIndex = asyncMatcher.end() - 1;
            int topLevelCommas = countTopLevelCommas(stripped, openParenIndex);
            if (topLevelCommas == 0) {
                int line = lineNumberAt(stripped, asyncMatcher.start());
                violations.add(fileLabel + ":" + line
                        + " CompletableFuture." + asyncMatcher.group(1)
                        + "(...) is missing an explicit Executor argument");
            }
        }

        Matcher parallelMatcher = PARALLEL_STREAM_PATTERN.matcher(stripped);
        while (parallelMatcher.find()) {
            int line = lineNumberAt(stripped, parallelMatcher.start());
            violations.add(fileLabel + ":" + line + " .parallelStream() uses ForkJoinPool.commonPool()");
        }

        return violations;
    }

    private static int countTopLevelCommas(String code, int openParenIndex) {
        int parenDepth = 0;
        int braceDepth = 0;
        int bracketDepth = 0;
        int topLevelCommas = 0;
        int idx = openParenIndex;
        while (idx < code.length()) {
            char ch = code.charAt(idx);
            if (ch == '(') {
                parenDepth++;
            } else if (ch == ')') {
                parenDepth--;
                if (parenDepth == 0) {
                    return topLevelCommas;
                }
            } else if (ch == '{') {
                braceDepth++;
            } else if (ch == '}' && braceDepth > 0) {
                braceDepth--;
            } else if (ch == '[') {
                bracketDepth++;
            } else if (ch == ']' && bracketDepth > 0) {
                bracketDepth--;
            } else if (ch == '<' && parenDepth == 1 && braceDepth == 0 && bracketDepth == 0) {
                int closeAngleIndex = findMatchingGenericClose(code, idx);
                if (closeAngleIndex >= 0) {
                    idx = closeAngleIndex + 1;
                    continue;
                }
            } else if (ch == ',' && parenDepth == 1 && braceDepth == 0 && bracketDepth == 0) {
                topLevelCommas++;
            }
            idx++;
        }
        return topLevelCommas;
    }

    private static int findMatchingGenericClose(String code, int openAngleIndex) {
        if (openAngleIndex + 1 < code.length() && code.charAt(openAngleIndex + 1) == '<') {
            return -1;
        }
        int angleDepth = 0;
        for (int idx = openAngleIndex; idx < code.length(); idx++) {
            char ch = code.charAt(idx);
            if (ch == '<') {
                if (idx > openAngleIndex && idx + 1 < code.length() && code.charAt(idx + 1) == '<') {
                    return -1;
                }
                angleDepth++;
            } else if (ch == '>') {
                angleDepth--;
                if (angleDepth == 0) {
                    return idx;
                }
            } else if (ch == '&' && idx + 1 < code.length() && code.charAt(idx + 1) == '&') {
                return -1;
            } else if (!isAllowedGenericTypeChar(ch)) {
                return -1;
            }
        }
        return -1;
    }

    private static boolean isAllowedGenericTypeChar(char ch) {
        return Character.isJavaIdentifierPart(ch)
                || Character.isWhitespace(ch)
                || ch == '.'
                || ch == ','
                || ch == '?'
                || ch == '&'
                || ch == '['
                || ch == ']';
    }

    private static String stripCommentsAndLiterals(String source) {
        StringBuilder out = new StringBuilder(source.length());
        int len = source.length();
        int idx = 0;
        while (idx < len) {
            char ch = source.charAt(idx);
            if (ch == '/' && idx + 1 < len && source.charAt(idx + 1) == '/') {
                idx += 2;
                out.append("  ");
                while (idx < len && source.charAt(idx) != '\n') {
                    out.append(' ');
                    idx++;
                }
            } else if (ch == '/' && idx + 1 < len && source.charAt(idx + 1) == '*') {
                idx += 2;
                out.append("  ");
                while (idx < len) {
                    if (source.charAt(idx) == '*' && idx + 1 < len && source.charAt(idx + 1) == '/') {
                        out.append("  ");
                        idx += 2;
                        break;
                    }
                    out.append(source.charAt(idx) == '\n' ? '\n' : ' ');
                    idx++;
                }
            } else if (ch == '"' && idx + 2 < len && source.charAt(idx + 1) == '"' && source.charAt(idx + 2) == '"') {
                idx += 3;
                out.append("   ");
                while (idx < len) {
                    char inner = source.charAt(idx);
                    if (inner == '\\' && idx + 1 < len) {
                        out.append(source.charAt(idx + 1) == '\n' ? " \n" : "  ");
                        idx += 2;
                    } else if (inner == '"'
                            && idx + 2 < len
                            && source.charAt(idx + 1) == '"'
                            && source.charAt(idx + 2) == '"') {
                        out.append("   ");
                        idx += 3;
                        break;
                    } else {
                        out.append(inner == '\n' ? '\n' : ' ');
                        idx++;
                    }
                }
            } else if (ch == '"') {
                idx++;
                out.append(' ');
                while (idx < len) {
                    char inner = source.charAt(idx);
                    if (inner == '\\' && idx + 1 < len) {
                        out.append("  ");
                        idx += 2;
                    } else if (inner == '"') {
                        out.append(' ');
                        idx++;
                        break;
                    } else {
                        out.append(inner == '\n' ? '\n' : ' ');
                        idx++;
                    }
                }
            } else if (ch == '\'') {
                idx++;
                out.append(' ');
                while (idx < len) {
                    char inner = source.charAt(idx);
                    if (inner == '\\' && idx + 1 < len) {
                        out.append("  ");
                        idx += 2;
                    } else if (inner == '\'') {
                        out.append(' ');
                        idx++;
                        break;
                    } else {
                        out.append(inner == '\n' ? '\n' : ' ');
                        idx++;
                    }
                }
            } else {
                out.append(ch);
                idx++;
            }
        }
        return out.toString();
    }

    private static int lineNumberAt(String text, int index) {
        int line = 1;
        for (int idx = 0; idx < index && idx < text.length(); idx++) {
            if (text.charAt(idx) == '\n') {
                line++;
            }
        }
        return line;
    }

    private static Path resolveTestJavaRoot() {
        Path direct = Path.of("src/test/java");
        if (Files.isDirectory(direct)) {
            return direct;
        }
        Path nested = Path.of("backend/src/test/java");
        if (Files.isDirectory(nested)) {
            return nested;
        }
        throw new IllegalStateException("Cannot locate test Java root from " + Path.of("").toAbsolutePath());
    }
}
