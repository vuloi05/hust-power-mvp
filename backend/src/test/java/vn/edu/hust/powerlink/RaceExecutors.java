package vn.edu.hust.powerlink;

import java.util.concurrent.Executor;

import org.springframework.core.task.SimpleAsyncTaskExecutor;

/**
 * Executor factory for latch-gated race tests.
 *
 * <p>{@code CompletableFuture.supplyAsync} without an executor runs on the JVM common pool, whose parallelism is
 * {@code cores - 1}. On a 2-vCPU CI runner that is a single thread, so N tasks that all wait on the same start latch
 * can never be ready together and the race setup times out. One virtual thread per task removes that dependency on
 * the host core count.
 */
public final class RaceExecutors {

    private RaceExecutors() {
    }

    public static Executor virtualThreadPerTask(String namePrefix) {
        SimpleAsyncTaskExecutor executor = new SimpleAsyncTaskExecutor(namePrefix + "-");
        executor.setVirtualThreads(true);
        return executor;
    }
}
