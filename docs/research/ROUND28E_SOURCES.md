<!-- cspell:words javap Fastly buildx microtasks cpus WHATWG ftyp mdat moov -->
# Round 28E — External Research & Authoritative Sources

- **Date**: `2026-12-15`
- **Purpose**: Ground fixes for PR #8 GitHub Actions run `49114776311` failures across Vitest/React 19 focus restoration, Chromium SSE/Playwright-CDP offline recovery, and Maven Central HTTP 429 resilience in Docker/GitHub Actions.

## 1. Maven Resolver HTTP 429 & Docker BuildKit / GHA Caching

1. **Apache Maven Resolver — Transport Configuration (`aether.transport.http.*`)**
   - Source: Apache Maven Resolver Official Configuration Reference (`https://maven.apache.org/resolver/configuration.html`) and direct inspection via `javap -constants` on `org.eclipse.aether.ConfigurationProperties` inside `maven:3.10.2-eclipse-temurin-25-alpine` (`maven-resolver-api-2.0.26.jar`).
   - Key findings:
     - Maven 3.10.2 uses Maven Resolver `2.0.26` (`maven-resolver-transport-apache-2.0.26.jar`, default native/apache HTTP transport, not legacy Wagon).
     - In `job_151082449765_prod_docker_failed.log` lines 839–863, Maven 3.10.2 retried 4 times (`attempt 1 of 4`, `retryInterval 5000 ms * count`) -> `5s + 10s + 15s = 30s` total backoff, then aborted on `HTTP Status: 429`.
     - Verified Resolver 2.0.26 configuration keys (settable via `backend/.mvn/maven.config` or `-D`):
       - `aether.transport.http.retryHandler.count` (default `3`, i.e. 4 attempts; increasing to `8` widens the retry backoff window).
       - `aether.transport.http.retryHandler.interval` (default `5000` ms) and `aether.transport.http.retryHandler.intervalMax` (default `300000` ms; capped at `60000` ms).
       - `aether.transport.http.retryHandler.serviceUnavailable` (default `"429,502,503,504"`).
       - `aether.transport.http.maxConnectionsPerRoute` (default `50`; lowering to `8` curtails burst concurrency against Fastly/Maven Central CDN from cold shared CI runner IPs).
2. **Docker BuildKit Cache Mount (`--mount=type=cache`) + `docker/bake-action` (`type=gha`)**
   - Source: Docker Official Docs (`https://docs.docker.com/build/cache/optimize/`, `https://docs.docker.com/build/ci/github-actions/cache/`) and `docker/setup-buildx-action` / `docker/bake-action`.
   - Key findings:
     - `RUN --mount=type=cache,target=/root/.m2/repository,sharing=locked` in `backend/Dockerfile` persists `/root/.m2/repository` across BuildKit builds without embedding `.m2` artifacts into intermediate or final image layers, and works natively on modern BuildKit/Compose without pulling an external `# syntax=` image tag.
     - Both `mvn -B dependency:go-offline` and `mvn -B clean package` MUST attach the same `--mount=type=cache,target=/root/.m2/repository,sharing=locked` mount because cache-mount contents are excluded from image layer snapshots.
     - In GitHub Actions, plain `docker compose build` ignores GHA cache storage; switching `docker-build` to `docker/setup-buildx-action` (`v4.4.1`) + `docker/bake-action` (`v7.5.0`) against `compose.yaml` + `compose.prod.yaml` with `*.cache-from=type=gha` and `*.cache-to=type=gha,mode=max` preserves BuildKit layers and cache mounts across workflow runs.

## 2. Vitest Fake Timers & React 19 Focus Restoration

1. **Vitest Timer Mocking & React 19 State Batching**
   - Source: Vitest Timer Mocking Guide (`https://vitest.dev/api/vi.html#vi-usefaketimers`), React 19 `useLayoutEffect` & Batching semantics, and Testing Library `fireEvent` behavior.
   - Key findings:
     - In `AiAssistantDrawer.test.tsx` (`R27 T6`), auth resolution remounts `AiAssistantDrawerInner` (`key={userIdentityKey}`), focusing `<textarea disabled={isSending}>`.
     - When `setIsSending(true)` and `setIsSending(false)` commit separately, `<textarea disabled>` blurs to `document.body`; when React 19 / slow-CPU scheduling coalesces them inside the submit microtasks, `<textarea>` remains `document.activeElement`, and `fireEvent.click(openQrBtn)` does not shift focus in jsdom/WebKit.
     - Root bug in `HoldQrModal.tsx`: `HoldQrModalBody` cleanup preferred `previousFocusRef.current` (`<textarea>`) over the explicitly supplied `returnFocusRef` (`qrReturnFocusRef` -> `ai-open-qr-btn-77`). Preferring the explicit `returnFocusRef` target when connected and enabled fixes both the React 19 batching race (`5/20` local failures under `--cpus=2`) and real-browser WebKit button-click focus restoration.

## 3. Chromium SSE (`EventSource`) & Offline/Online Recovery Determinism

1. **WHATWG `EventSource`, `RoomCameraPanel` Stream State, & `OutletMapWorkspace` Sync**
   - Source: WHATWG HTML Server-Sent Events (`https://html.spec.whatwg.org/multipage/server-sent-events.html`) and HTMLMediaElement `error` / `MEDIA_ERR_SRC_NOT_SUPPORTED` spec.
   - Key findings:
     - Reproduced locally `1/20` under `--cpus=1` contention (`run 9: FAIL` at `tier4-r28-vision-camera.test.js:517`, `Expected no-reload ONLINE recovery on camera panel + 2D blueprint`).
     - Investigation inspects the interaction between `MOCK_DEMO_MP4_BYTES` (`ftyp + free + mdat` lacking a `moov` box in `e2e/src/mock-server.ts`), `RoomCameraPanel.tsx` (`<video onError>` vs `getRoomCamera` `setStreamError(false)`), and `OutletMapWorkspace.tsx` (`handleWorkspaceCameraStatusChange` skipping optimistic `event.overlays` application vs `handleWorkspaceVisionDeskUpdate`).
