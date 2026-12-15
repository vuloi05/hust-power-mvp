import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';
import * as endpointsMod from './endpoints';
import {
  checkInDesk,
  forgotPassword,
  getActiveDesk,
  getBuildings,
  getLendingStatus,
  getRooms,
  getStaffLoans,
  isEmailLocalPartMatchingStudentCode,
  normalizeBuilding,
  patchAdminBuilding,
  resetPassword,
  sanitizeShiftCode,
} from './endpoints';
import { ApiError, parseRetryAfter } from './problemDetail';

describe('API client & defensive guards D1-D10', () => {
  it('D1: normalizes both bare RoomSummary[] and envelope responses in getRooms()', async () => {
    const bareFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            code: 'D9-306',
            nameVi: 'Phòng D9-306',
            nameEn: 'Room D9-306',
            nameJa: 'D9-306室',
            buildingCode: 'D9',
            floorNumber: 3,
            roomProfile: 'LECTURE_TIERED',
            capacitySeats: 96,
            layoutWidth: 12,
            layoutHeight: 8,
            noiseLevel: 'MODERATE',
            hasNearWindow: true,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client1 = createApiClient({ fetchImpl: bareFetch });
    const bareResult = await getRooms({ buildingCode: 'D9' }, client1);
    expect(bareResult.rooms).toHaveLength(1);
    expect(bareResult.previewNextShift).toBe(false);
    expect(bareResult.contextualGuidance).toBeNull();

    const envFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          rooms: [],
          resolvedShiftCode: 'CA_1',
          previewNextShift: true,
          excludedViewOnlyCount: 7,
          contextualGuidance: {
            queriedCode: 'D3,5-201',
            buildingCode: 'D3-5',
            nearestActiveBuildingCode: 'D9',
            distanceMeters: 120,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client2 = createApiClient({ fetchImpl: envFetch });
    const envResult = await getRooms({ query: 'D3,5-201' }, client2);
    expect(envResult.previewNextShift).toBe(true);
    expect(envResult.resolvedShiftCode).toBe('CA_1');
    expect(envResult.excludedViewOnlyCount).toBe(7);
    expect(envResult.contextualGuidance?.nearestActiveBuildingCode).toBe('D9');
  });

  it('D2: returns null on 404/405 for getStaffLoans() while preserving 401/403 ApiErrors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'RESOURCE_NOT_FOUND', status: 404 }), {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getStaffToken: () => 'staff-token-1',
    });

    expect(await getStaffLoans({}, client)).toBeNull();
    await expect(getStaffLoans({}, client)).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED_STAFF',
    });
  });

  it('D3: normalizes architecturalCues (string | string[]) and floorCount -> floors in getBuildings()', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            code: 'D9',
            nameVi: 'Giảng đường D9',
            nameEn: 'Lecture Hall D9',
            nameJa: 'D9講義棟',
            zone: 'SOUTHEAST_LECTURE',
            powerLinkEnabled: true,
            floorCount: 5,
            mapX: 18,
            mapZ: 10,
            footprintW: 16,
            footprintD: 7.5,
            height: 5,
            silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
            architecturalCues: '5-story slab; paired behind TQB',
            totalDesks: 88,
            availablePortsCount: 34,
            nearbyCountersCount: 1,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = createApiClient({ fetchImpl: fetchMock });
    const buildings = await getBuildings(client);
    expect(buildings[0]?.floors).toBe(5);
    expect(buildings[0]?.architecturalCues).toEqual(['5-story slab', 'paired behind TQB']);
  });

  it('D6: returns null on 204 No Content in getActiveDesk() without calling response.json()', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(null, { status: 204 }),
    );
    const client = createApiClient({ fetchImpl: fetchMock });

    const active = await getActiveDesk('20225678', client);
    expect(active).toBeNull();
    const requestInit = fetchMock.mock.calls[0]?.[1];
    const headers = new Headers(requestInit?.headers);
    expect(headers.get('X-Student-Code')).toBe('20225678');
  });

  it('D8 & D9: mirrors X-Student-Code with body.studentCode and omits BETWEEN_SHIFTS', async () => {
    expect(sanitizeShiftCode('BETWEEN_SHIFTS')).toBeUndefined();
    expect(sanitizeShiftCode('CA_2')).toBe('CA_2');

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          sessionId: 10,
          deskId: 42,
          deskCode: 'D9-306-A1',
          roomCode: 'D9-306',
          status: 'ACTIVE',
          checkedInAt: '2026-12-01T08:00:00Z',
          autoResetAt: '2026-12-01T09:15:00Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = createApiClient({ fetchImpl: fetchMock, getLanguage: () => 'ja' });
    await checkInDesk(42, { studentCode: ' 20225678 ', shiftCode: 'BETWEEN_SHIFTS' }, client);

    const init = fetchMock.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get('X-Student-Code')).toBe('20225678');
    expect(headers.get('Accept-Language')).toBe('ja');
    expect(JSON.parse(String(init?.body))).toEqual({ studentCode: '20225678' });
  });

  it('D10: parses RFC 9457 ProblemDetail (409 suggestedAlternatives, 400 violations, 429 Retry-After) and blocks HTML leakage', async () => {
    const fixedNow = Date.parse('2026-12-01T08:00:00Z');
    expect(parseRetryAfter('45', fixedNow)).toBe(45);
    expect(parseRetryAfter('Tue, 01 Dec 2026 08:00:30 GMT', fixedNow)).toBe(30);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 409,
            code: 'OUT_OF_STOCK',
            detail: 'Counter empty',
            suggestedAlternatives: [
              {
                counterId: 4,
                counterCode: 'TQB-T3',
                buildingCode: 'TQB',
                floorNumber: 3,
                availableBatteries: 7,
                availableExtensionCords: 4,
              },
            ],
          }),
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 429,
            code: 'RATE_LIMIT_EXCEEDED',
            detail: 'Slow down',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/problem+json',
              'Retry-After': '15',
              'X-RateLimit-Remaining': '0',
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response('<html><body><h1>502 Bad Gateway</h1></body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('<!doctype html><html><body>Unexpected SPA fallback</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      );

    const client = createApiClient({ fetchImpl: fetchMock, nowMs: () => fixedNow });

    await expect(client.request('/v1/holds', { method: 'POST' })).rejects.toMatchObject({
      code: 'OUT_OF_STOCK',
      suggestedAlternatives: [{ counterCode: 'TQB-T3', availableBatteries: 7 }],
    });

    await expect(client.request('/v1/holds', { method: 'POST' })).rejects.toMatchObject({
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSeconds: 15,
      rateLimitRemaining: 0,
    });

    try {
      await client.request('/health');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiErr = error as ApiError;
      expect(apiErr.code).toBe('UNEXPECTED_RESPONSE');
      expect(apiErr.message).not.toContain('Bad Gateway');
      expect(apiErr.message).not.toContain('<html>');
    }

    try {
      await client.request('/v1/rooms');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiErr = error as ApiError;
      expect(apiErr.code).toBe('UNEXPECTED_RESPONSE');
      expect(apiErr.message).not.toContain('Unexpected SPA fallback');
      expect(apiErr.message).not.toContain('SyntaxError');
    }
  });

  it('D6 & D10 regression: throws ApiError on 401/404/502 with Content-Length: 0 while allowing 200/204 empty responses', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 401, headers: { 'Content-Length': '0' } }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json', 'Content-Length': '0' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 502, headers: { 'Content-Length': '0' } }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 200, headers: { 'Content-Length': '0' } }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 401, headers: { 'Content-Length': '0' } }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 404, headers: { 'Content-Length': '0' } }),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getStaffToken: () => 'staff-token-1',
    });

    await expect(client.request('/v1/staff/loans')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED_STAFF',
    });

    await expect(client.request('/v1/rooms/D9-999/map')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
    });

    await expect(client.request('/v1/topology/buildings')).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'UNEXPECTED_RESPONSE',
    });

    expect(await client.request<undefined>('/v1/desks/1/ping')).toBeUndefined();

    await expect(getStaffLoans({}, client)).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED_STAFF',
    });

    expect(await getStaffLoans({}, client)).toBeNull();
  });

  it('D5 & D10 regression: rejects decimal/malformed numeric Retry-After strings before Date.parse', () => {
    const fixedNow = Date.parse('2026-12-01T08:00:00Z');
    expect(parseRetryAfter('45.5', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('2026.5', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('-5', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('+5', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('.5', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('45.', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('0', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('1.2.3', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('abc', fixedNow)).toBeUndefined();
    expect(parseRetryAfter('45', fixedNow)).toBe(45);
    expect(parseRetryAfter('2026', fixedNow)).toBe(2026);
    expect(parseRetryAfter('Tue, 01 Dec 2026 08:00:30 GMT', fixedNow)).toBe(30);
  });

  it('D1 & D3 regression: guards malformed 200 payloads in getBuildings()/getRooms() and null architecturalCues', async () => {
    const normalizedNull = normalizeBuilding({
      code: 'D9',
      nameVi: 'Giảng đường D9',
      nameEn: 'Lecture Hall D9',
      nameJa: 'D9講義棟',
      zone: 'SOUTHEAST_LECTURE',
      powerLinkEnabled: true,
      floors: 5,
      mapX: 18,
      mapZ: 10,
      footprintW: 16,
      footprintD: 7.5,
      height: 5,
      silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
      architecturalCues: null,
      totalDesks: 88,
      availablePortsCount: 34,
      nearbyCountersCount: 1,
    });
    expect(normalizedNull.architecturalCues).toEqual([]);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(null), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ previewNextShift: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(null), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const client = createApiClient({ fetchImpl: fetchMock });

    await expect(getRooms({}, client)).rejects.toMatchObject({
      name: 'ApiError',
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
    });

    await expect(getRooms({}, client)).rejects.toMatchObject({
      name: 'ApiError',
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
    });

    await expect(getBuildings(client)).rejects.toMatchObject({
      name: 'ApiError',
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
    });

    await expect(getBuildings(client)).rejects.toMatchObject({
      name: 'ApiError',
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
    });
  });

  it('D6 & D10 regression: trims OWS whitespace in Content-Length even for non-trimming Headers mocks', async () => {
    const createMockResponse = (
      status: number,
      headerMap: Record<string, string>,
      jsonBody?: unknown,
    ): Response =>
      ({
        status,
        ok: status >= 200 && status < 300,
        headers: {
          get(name: string): string | null {
            const key = Object.keys(headerMap).find(
              (k) => k.toLowerCase() === name.toLowerCase(),
            );
            return key !== undefined ? headerMap[key] : null;
          },
        },
        json: () => Promise.resolve(jsonBody),
      }) as unknown as Response;

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(createMockResponse(200, { 'Content-Length': ' 0 ' }))
      .mockResolvedValueOnce(
        createMockResponse(401, {
          'Content-Type': 'application/problem+json',
          'Content-Length': ' 0 ',
        }),
      )
      .mockResolvedValueOnce(
        createMockResponse(
          200,
          { 'Content-Type': 'application/json', 'Content-Length': ' 12 ' },
          { ok: true },
        ),
      );

    const client = createApiClient({ fetchImpl: fetchMock });

    expect(await client.request<undefined>('/v1/ping')).toBeUndefined();

    await expect(client.request('/v1/staff/loans')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED_STAFF',
    });

    await expect(client.request<{ ok: boolean }>('/v1/check')).resolves.toEqual({ ok: true });
  });

  it('M2: includes credentials, supports PATCH, invokes onUnauthorized on 401, and omits blank studentCode', async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 1,
            code: 'D9',
            nameVi: 'D9',
            nameEn: 'D9',
            nameJa: 'D9',
            zone: 'SOUTHEAST_LECTURE',
            powerLinkEnabled: false,
            floors: 5,
            totalDesks: 88,
            freePorts: 20,
            totalPorts: 40,
            nearbyCountersCount: 1,
            architecturalCues: null,
            architecturalCueKeys: ['building.d9.cue_lecture_slab'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ activeHold: null, activeLoan: null, history: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getAuthToken: () => 'auth-jwt-token',
      onUnauthorized,
    });

    await patchAdminBuilding('D9', { powerLinkEnabled: false }, client);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');
    const patchHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(patchHeaders.get('Authorization')).toBe('Bearer auth-jwt-token');

    await getActiveDesk('', client);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/student/active-desk');
    const activeHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers);
    expect(activeHeaders.has('X-Student-Code')).toBe(false);

    await getLendingStatus(null, client);
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/student/lending-status');

    await expect(client.request('/v1/admin/overview')).rejects.toMatchObject({
      status: 401,
    });
    expect(onUnauthorized).toHaveBeenCalledWith('/v1/admin/overview');
  });

  it('F10: retries 401 once via refreshAuth with new token, prevents loop on failed retry, and skips non-refreshable auth paths', async () => {
    let activeToken: string | null = 'expired-jwt';
    const onUnauthorized = vi.fn();
    const refreshAuth = vi.fn(async () => {
      activeToken = 'refreshed-jwt-2';
      return activeToken;
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. Initial /v1/rooms returns 401, retry gets 200 with refreshed token
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ rooms: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 2. /v1/auth/login returns 401 -> MUST NOT trigger refreshAuth
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      // 3. /v1/auth/setup-password returns 401 -> SHOULD refresh once and succeed
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ token: 'jwt-3', expiresAt: '2026-12-03T00:00:00Z', user: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 4. Retry also returns 401 -> calls onUnauthorized once and throws without infinite loop
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getAuthToken: () => activeToken,
      refreshAuth,
      onUnauthorized,
    });

    await getRooms({}, client);
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
    const retryHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers);
    expect(retryHeaders.get('Authorization')).toBe('Bearer refreshed-jwt-2');

    await expect(
      client.request('/v1/auth/login', { method: 'POST', body: { username: 'a', password: 'b' } }),
    ).rejects.toMatchObject({ status: 401 });
    expect(refreshAuth).toHaveBeenCalledTimes(1);

    await client.request('/v1/auth/setup-password', {
      method: 'POST',
      body: { newPassword: 'Password@123' },
    });
    expect(refreshAuth).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(client.request('/v1/admin/overview')).rejects.toMatchObject({ status: 401 });
    expect(refreshAuth).toHaveBeenCalledTimes(3);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith('/v1/admin/overview');
  });

  it('R5: forgotPassword/resetPassword preserve newPassword spaces, skip 401 refresh, and parse INVALID_RESET_CODE & MAIL_DELIVERY_FAILED', async () => {
    const refreshAuth = vi.fn(async () => 'should-not-refresh');
    const onUnauthorized = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accepted: true,
            expiresInMinutes: 15,
            deliveryMode: 'sandbox',
            sandboxPreviewCode: 'ABCD1234',
            message: 'Accepted',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            reset: true,
            message: 'Password reset complete',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'INVALID_RESET_CODE', status: 400 }), {
          status: 400,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'MAIL_DELIVERY_FAILED', status: 503 }), {
          status: 503,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      );

    const client = createApiClient({ fetchImpl: fetchMock, refreshAuth, onUnauthorized });

    const forgotRes = await forgotPassword({ identifier: '  20235768  ' }, client);
    expect(forgotRes.sandboxPreviewCode).toBe('ABCD1234');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      identifier: '20235768',
    });

    const resetRes = await resetPassword(
      { identifier: ' 20235768 ', code: '  ABCD1234  ', newPassword: '  KeepSpaces@2026  ' },
      client,
    );
    expect(resetRes.reset).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      identifier: '20235768',
      code: 'ABCD1234',
      newPassword: '  KeepSpaces@2026  ',
    });

    await expect(resetPassword({ identifier: '20235768', code: 'BAD000', newPassword: 'Password@123' }, client)).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_RESET_CODE',
    });

    await expect(forgotPassword({ identifier: '20235768' }, client)).rejects.toMatchObject({
      status: 503,
      code: 'MAIL_DELIVERY_FAILED',
    });

    await expect(forgotPassword({ identifier: '20235768' }, client)).rejects.toMatchObject({ status: 401 });
    await expect(
      resetPassword({ identifier: '20235768', code: 'ABCD1234', newPassword: 'Password@123' }, client),
    ).rejects.toMatchObject({ status: 401 });
    expect(refreshAuth).not.toHaveBeenCalled();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('throws AbortError and skips onUnauthorized when aborted during 401 refreshAuth or response.json()', async () => {
    const controller = new AbortController();
    const onUnauthorized = vi.fn();
    const refreshAuth = vi.fn(async () => {
      controller.abort();
      return 'new-valid-jwt';
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: () => Promise.reject(new DOMException('Aborted', 'AbortError')),
      } as unknown as Response)
      .mockResolvedValueOnce({
        status: 400,
        ok: false,
        headers: new Headers({ 'Content-Type': 'application/problem+json' }),
        json: () => Promise.reject(new DOMException('Aborted', 'AbortError')),
      } as unknown as Response);

    const client = createApiClient({
      fetchImpl: fetchMock,
      refreshAuth,
      onUnauthorized,
    });

    await expect(
      client.request('/v1/rooms', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(client.request('/v1/rooms')).rejects.toMatchObject({ name: 'AbortError' });
    await expect(client.request('/v1/rooms')).rejects.toMatchObject({ name: 'AbortError' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('R10: serializes array query parameters as CSV in getStaffLoans({ studentCode, status: ["ACTIVE", "OVERDUE"] })', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getStaffToken: () => 'staff-token-csv',
    });

    await getStaffLoans(
      { studentCode: ' 20235776 ', status: ['ACTIVE', 'OVERDUE'] },
      client,
    );

    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).toBe('/api/v1/staff/loans?status=ACTIVE%2COVERDUE&studentCode=20235776');
  });

  it('R13 fail-first (A2): does not export passwordless createStudentSession endpoint', () => {
    expect('createStudentSession' in endpointsMod).toBe(false);
  });

  it('Item 1: refreshes once via single-flight lock on /v1/ai/* 401, suppresses logout on post-refresh 401, logs out once on failed refresh, and preserves 503 detail', async () => {
    let activeToken: string | null = 'expired-admin-jwt';
    const onUnauthorized = vi.fn();
    const refreshAuth = vi.fn<() => Promise<string | null>>(async () => {
      await Promise.resolve();
      activeToken = 'fresh-admin-jwt';
      return activeToken;
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. 3 parallel /v1/ai/admin/* calls return 401 -> 1 single-flight refresh -> all 3 retry & succeed 200
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ primaryProvider: 'groq' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'online' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ range: '24h' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 2. Retry still returns 401 after refresh succeeds (secret mismatch) -> NO logout, authRefreshStatus: 'succeeded'
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'AI HMAC mismatch' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'AI HMAC mismatch' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      // 3. Refresh fails -> logout once, authRefreshStatus: 'failed', authUnauthorizedDispatched: true
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      // 4. 503 HUST_POWER_AUTH_SECRET preserved without refresh or logout
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            detail: 'HUST_POWER_AUTH_SECRET is missing',
          }),
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getStaffToken: () => activeToken,
      refreshAuth,
      onUnauthorized,
    });

    const parallelResults = await Promise.all([
      client.request<{ primaryProvider: string }>('/v1/ai/admin/config', { staffAuth: true }),
      client.request<{ status: string }>('/v1/ai/admin/router-status', { staffAuth: true }),
      client.request<{ range: string }>('/v1/ai/admin/usage', { staffAuth: true }),
    ]);
    expect(parallelResults).toEqual([
      { primaryProvider: 'groq' },
      { status: 'online' },
      { range: '24h' },
    ]);
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(client.request('/v1/ai/admin/config', { staffAuth: true })).rejects.toMatchObject({
      status: 401,
      authRefreshStatus: 'succeeded',
      authUnauthorizedDispatched: false,
    });
    expect(refreshAuth).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).not.toHaveBeenCalled();

    refreshAuth.mockResolvedValueOnce(null);
    await expect(client.request('/v1/ai/admin/config', { staffAuth: true })).rejects.toMatchObject({
      status: 401,
      authRefreshStatus: 'failed',
      authUnauthorizedDispatched: true,
    });
    expect(refreshAuth).toHaveBeenCalledTimes(3);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledWith('/v1/ai/admin/config');

    await expect(client.request('/v1/ai/admin/config', { staffAuth: true })).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      detail: 'HUST_POWER_AUTH_SECRET is missing',
    });
    expect(refreshAuth).toHaveBeenCalledTimes(3);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('Item 1: refreshes /v1/auth/me on 401 unless skipAuthRefresh is true', async () => {
    let token: string | null = 'expired-jwt';
    const onUnauthorized = vi.fn();
    const refreshAuth = vi.fn(async () => {
      token = 'fresh-jwt';
      return token;
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. With skipAuthRefresh: true -> no refresh, no onUnauthorized
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      // 2. Without skipAuthRefresh -> refreshes once and retries to 200
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user: { id: 1, username: 'admin_hust', role: 'ADMIN' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getAuthToken: () => token,
      refreshAuth,
      onUnauthorized,
    });

    await expect(
      client.request('/v1/auth/me', { skipAuthRefresh: true }),
    ).rejects.toMatchObject({ status: 401, authRefreshStatus: 'skipped' });
    expect(refreshAuth).not.toHaveBeenCalled();
    expect(onUnauthorized).not.toHaveBeenCalled();

    const meRes = await client.request<{ user: { username: string } }>('/v1/auth/me');
    expect(meRes.user.username).toBe('admin_hust');
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('defaults GET requests to cache: no-cache while letting mutations and explicit overrides pass through', async () => {
    const seenCaches: Array<{ method: string; cache: RequestCache | undefined }> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenCaches.push({
        method: init?.method ?? 'GET',
        cache: init?.cache,
      });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const client = createApiClient({
      fetchImpl: fetchMock,
    });

    await client.request('/v1/counters');
    await client.request('/v1/counters', { cache: 'reload' });
    await client.request('/v1/holds', {
      method: 'POST',
      body: { counterCode: 'C1-101', durationMinutes: 60 },
    });

    expect(seenCaches).toEqual([
      { method: 'GET', cache: 'no-cache' },
      { method: 'GET', cache: 'reload' },
      { method: 'POST', cache: undefined },
    ]);
  });

  it('R2 & R3: isEmailLocalPartMatchingStudentCode validates 6 digits while blocking +tag spoofs, and non-refreshable auth routes skip 401 refresh', async () => {
    expect(isEmailLocalPartMatchingStudentCode('anh.nm235768@sis.hust.edu.vn', '20235768')).toBe(true);
    expect(isEmailLocalPartMatchingStudentCode('an.nv2357681@sis.hust.edu.vn', '20235768')).toBe(true);
    expect(isEmailLocalPartMatchingStudentCode('20235768@sis.hust.edu.vn', '20235768')).toBe(true);
    expect(isEmailLocalPartMatchingStudentCode('  ANH.NM235768@SIS.HUST.EDU.VN ', ' 20235768 ')).toBe(true);

    expect(isEmailLocalPartMatchingStudentCode('attacker+235768@sis.hust.edu.vn', '20235768')).toBe(false);
    expect(isEmailLocalPartMatchingStudentCode('wrongname@sis.hust.edu.vn', '20235768')).toBe(false);
    expect(isEmailLocalPartMatchingStudentCode('anh.nm991234@sis.hust.edu.vn', '19991234')).toBe(false);
    expect(isEmailLocalPartMatchingStudentCode('not-an-email', '20235768')).toBe(false);

    const refreshAuth = vi.fn(async () => 'should-not-refresh');
    const onUnauthorized = vi.fn();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ status: 401, code: 'INVALID_CREDENTIALS' }), {
        status: 401,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    const client = createApiClient({ fetchImpl: fetchMock, refreshAuth, onUnauthorized });

    await expect(
      client.request('/v1/auth/login', {
        method: 'POST',
        body: { username: '20235768', password: 'wrong' },
      }),
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      client.request('/v1/auth/reset-password', {
        method: 'POST',
        body: { identifier: '20235768', code: 'BADCODE', newPassword: 'Password123' },
      }),
    ).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });

    expect(refreshAuth).not.toHaveBeenCalled();
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
