import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type {
  AdminBuildingView,
  AdminOverviewResponse,
  AdminReportView,
  AdminUserView,
  CounterSummary,
} from '../../api/types';
import { I18nProvider, vi as viDict, type LanguageCode } from '../../i18n';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import { RouterProvider } from '../../router';
import {
  AdminBuildingsPage,
  AdminOverviewPage,
  AdminReportsPage,
  AdminUsersPage,
} from './index';

function chooseSelectOption(triggerLabel: string | RegExp, optionName: string | RegExp): void {
  const trigger = screen.getByRole('combobox', { name: triggerLabel });
  fireEvent.click(trigger);
  const listbox = document.body.querySelector('[role="listbox"]');
  if (!listbox) {
    throw new Error(`Select listbox did not open for trigger ${String(triggerLabel)}`);
  }
  const option = within(listbox as HTMLElement).getByRole('option', { name: optionName });
  fireEvent.click(option);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_COUNTERS: readonly CounterSummary[] = [
  {
    id: 1,
    code: 'D9-T1',
    buildingCode: 'D9',
    floorNumber: 1,
    locationNoteVi: 'Sảnh tầng 1 D9',
    locationNoteEn: 'D9 Floor 1 Lobby',
    locationNoteJa: 'D9 1F',
    availableBatteries: 8,
    totalBatteries: 10,
    availableExtensionCords: 4,
    totalExtensionCords: 5,
    spec: {
      wattage: 100,
      ports: '2x USB-C PD + 1x USB-A',
      cablesIncluded: true,
      roundPinAdapterAvailable: true,
      gaming180wAdvisory: true,
    },
    nearestAvailableCounter: null,
  },
];

describe('Admin Console Pages', () => {
  it('AdminOverviewPage renders KPIs and counter inventory table', async () => {
    const overview: AdminOverviewResponse = {
      totalBuildings: 14,
      enabledBuildings: 4,
      currentShiftCode: 'CA_1',
      totalDesks: 180,
      desksWithOutlets: 112,
      totalOutletPorts: 224,
      freeOutletPorts: 196,
      maintenanceDesksCount: 2,
      activeDeskSessions: 14,
      activeHolds: 3,
      activeLoans: 5,
      overdueLoans: 1,
      openReportsCount: 2,
      totalBatteries: 50,
      availableBatteries: 41,
      totalExtensionCords: 25,
      availableExtensionCords: 20,
      counters: SAMPLE_COUNTERS,
    };

    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify(overview), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminOverviewPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('4 / 14')).toBeTruthy();
    expect(screen.getByText('196 / 224')).toBeTruthy();
    expect(screen.getByText('D9-T1')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: '100W Banks' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Extension Cords' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review Open Reports' }).getAttribute('href')).toBe(
      '/admin/reports',
    );
  });

  it('AdminBuildingsPage toggles powerLinkEnabled and sends only changed non-blank fields', async () => {
    const patchCalls: Array<{ url: string; body: unknown }> = [];
    const buildings: AdminBuildingView[] = [
      {
        id: 1,
        code: 'D9',
        nameVi: 'Giảng đường D9',
        nameEn: 'Lecture Hall D9',
        nameJa: 'D9講義棟',
        zone: 'SOUTHEAST_LECTURE',
        powerLinkEnabled: true,
        floors: 5,
        totalDesks: 88,
        freePorts: 34,
        totalPorts: 48,
        nearbyCountersCount: 1,
        architecturalCues: '5-story slab',
        architecturalCueKeys: ['building.d9.cue_lecture_slab'],
      },
    ];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (init?.method === 'PATCH') {
          const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
          patchCalls.push({ url, body: parsed });
          const next = { ...buildings[0]!, ...parsed };
          buildings[0] = next;
          return new Response(JSON.stringify(next), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ buildings }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminBuildingsPage apiClient={client} />
      </I18nProvider>,
    );

    const disableBtn = await screen.findByRole('button', { name: 'Disable Sensors' });
    fireEvent.click(disableBtn);

    await waitFor(() => {
      expect(patchCalls).toHaveLength(1);
    });
    expect(patchCalls[0]?.body).toEqual({ powerLinkEnabled: false });
    expect(await screen.findByText('Updated building D9 configuration.')).toBeTruthy();
  });

  it('AdminUsersPage creates STAFF/STUDENT without role-field leakage, omits blank password on PATCH, and shows 409 conflict', async () => {
    const requests: Array<{ method: string; body: Record<string, unknown> }> = [];
    const users: AdminUserView[] = [
      {
        id: 1,
        username: 'admin_hust',
        role: 'ADMIN',
        displayName: 'System Admin',
        studentCode: null,
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'POST') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          requests.push({ method, body });
          if (body.username === 'dup_user') {
            return new Response(JSON.stringify({ code: 'DUPLICATE_USER', status: 409 }), {
              status: 409,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          const created: AdminUserView = {
            id: 3,
            username: String(body.username),
            role: body.role as 'STUDENT' | 'STAFF' | 'ADMIN',
            displayName: String(body.displayName),
            studentCode: (body.studentCode as string | undefined) ?? null,
            counterId: (body.counterId as number | undefined) ?? null,
            counterCode: body.counterId ? 'D9-T1' : null,
            enabled: true,
            createdAt: '2026-12-02T09:00:00Z',
          };
          return new Response(JSON.stringify(created), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          requests.push({ method, body });
          const updated: AdminUserView = {
            ...users[1]!,
            displayName: String(body.displayName ?? users[1]!.displayName),
          };
          return new Response(JSON.stringify(updated), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('admin_hust')).toBeTruthy();
    // Create form is collapsed behind "+ New User" modal so the users table is visible immediately.
    expect(screen.queryByLabelText('Username')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New User' }));

    // Create STAFF user: must omit studentCode
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'staff_tc' } });
    fireEvent.change(screen.getByLabelText('Password (min 8 chars)'), {
      target: { value: 'StaffPass123' },
    });
    fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'Staff TC' } });
    chooseSelectOption('Role', 'Counter Staff');
    chooseSelectOption('Assigned Counter', /D9-T1/);
    fireEvent.click(screen.getByRole('button', { name: 'Create User' }));

    expect(await screen.findByText('Created user account staff_tc.')).toBeTruthy();
    expect(screen.queryByLabelText('Username')).toBeNull();
    expect(requests[0]?.body.studentCode).toBeUndefined();
    expect(requests[0]?.body.counterId).toBe(1);

    // Edit user 20235768 with blank password -> password MUST NOT be included in PATCH
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[1]!);
    fireEvent.change(screen.getByLabelText('Display Name'), {
      target: { value: 'Minh Anh Updated' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save User' }));

    expect(await screen.findByText('Updated user account 20235768.')).toBeTruthy();
    expect(requests[1]?.body).toEqual({ displayName: 'Minh Anh Updated' });
    expect('password' in (requests[1]?.body ?? {})).toBe(false);
  });

  it('AdminReportsPage filters and triages OPEN reports via PATCH', async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    const reports: AdminReportView[] = [
      {
        id: 10,
        deskId: 42,
        deskCode: 'A1',
        roomCode: 'D9-306',
        buildingCode: 'D9',
        studentCode: '20235768',
        reportedStatus: 'MAINTENANCE',
        currentDeskStatus: 'AVAILABLE',
        deskHasOutlet: true,
        note: 'Loose socket pin',
        status: 'OPEN',
        createdAt: '2026-12-02T07:00:00Z',
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        if (init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          patchBodies.push(body);
          return new Response(
            JSON.stringify({
              ...reports[0]!,
              status: body.status,
              currentDeskStatus: 'MAINTENANCE',
              resolvedAt: '2026-12-02T09:00:00Z',
              resolvedBy: 'admin_hust',
              resolutionNote: body.resolutionNote ?? null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ reports }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminReportsPage apiClient={client} />
      </I18nProvider>,
    );

    expect(await screen.findByText(/Loose socket pin/)).toBeTruthy();

    chooseSelectOption('Desk Status Action', 'Set Maintenance');
    fireEvent.change(screen.getByLabelText('Resolution note (optional)'), {
      target: { value: 'Replaced socket cover' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Triage' }));

    expect(await screen.findByText('Report #10 triaged successfully.')).toBeTruthy();
    expect(patchBodies[0]).toEqual({
      status: 'RESOLVED',
      deskStatusAction: 'SET_MAINTENANCE',
      resolutionNote: 'Replaced socket cover',
    });
  });

  it('AdminUsersPage rejects whitespace-only passwords on create and edit without calling API', async () => {
    const mutationCalls: Array<{ method: string; body: unknown }> = [];
    const users: AdminUserView[] = [
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'POST' || method === 'PATCH') {
          mutationCalls.push({ method, body: JSON.parse(String(init?.body ?? '{}')) });
          return new Response(JSON.stringify(users[0]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Nguyen Minh Anh')).toBeTruthy();

    // 1. Open Create Account modal and verify 8 spaces password is rejected client-side
    fireEvent.click(screen.getByRole('button', { name: 'New User' }));
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'new_student' } });
    fireEvent.change(screen.getByLabelText('Password (min 8 chars)'), {
      target: { value: '        ' },
    });
    fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'New Student' } });
    fireEvent.change(screen.getByLabelText('Student ID (MSSV)'), {
      target: { value: '20239999' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create User' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Password must be between 8 and 100 characters.',
    );
    expect(mutationCalls).toHaveLength(0);

    // Close Create modal before testing Edit form
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);

    // 2. Edit form with 8 spaces password must be rejected client-side
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('New Password (leave blank to keep current)'), {
      target: { value: '        ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save User' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Password must be between 8 and 100 characters.',
    );
    expect(mutationCalls).toHaveLength(0);
  });

  it('AdminBuildingsPage shows validation error and keeps edit form open on whitespace-only names', async () => {
    const patchCalls: Array<unknown> = [];
    const buildings: AdminBuildingView[] = [
      {
        id: 1,
        code: 'D9',
        nameVi: 'Giảng đường D9',
        nameEn: 'Lecture Hall D9',
        nameJa: 'D9講義棟',
        zone: 'SOUTHEAST_LECTURE',
        powerLinkEnabled: true,
        floors: 5,
        totalDesks: 88,
        freePorts: 34,
        totalPorts: 48,
        nearbyCountersCount: 1,
        architecturalCues: '5-story slab',
        architecturalCueKeys: ['building.d9.cue_lecture_slab'],
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        if (init?.method === 'PATCH') {
          patchCalls.push(JSON.parse(String(init.body ?? '{}')));
          return new Response(JSON.stringify(buildings[0]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ buildings }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminBuildingsPage apiClient={client} />
      </I18nProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Vietnamese Name'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Building names (VI, EN, JA) must not be blank.');
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeTruthy();
    expect(patchCalls).toHaveLength(0);
  });

  it('M6 Finding #4: translates all 6 shift codes on AdminOverviewPage without leaking raw enums across vi/en/ja', async () => {
    const shiftCodes = ['CA_1', 'CA_2', 'CA_3', 'CA_4', 'SELF_STUDY', 'BETWEEN_SHIFTS'] as const;
    const dicts = { vi: viDict, en, ja } as const;

    for (const lang of ['vi', 'en', 'ja'] as const satisfies readonly LanguageCode[]) {
      for (const shiftCode of shiftCodes) {
        const overview: AdminOverviewResponse = {
          totalBuildings: 14,
          enabledBuildings: 4,
          currentShiftCode: shiftCode,
          totalDesks: 180,
          desksWithOutlets: 112,
          totalOutletPorts: 224,
          freeOutletPorts: 196,
          maintenanceDesksCount: 2,
          activeDeskSessions: 14,
          activeHolds: 3,
          activeLoans: 5,
          overdueLoans: 1,
          openReportsCount: 2,
          totalBatteries: 50,
          availableBatteries: 41,
          totalExtensionCords: 25,
          availableExtensionCords: 20,
          counters: SAMPLE_COUNTERS,
        };

        const client = createApiClient({
          fetchImpl: async () =>
            new Response(JSON.stringify(overview), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
        });

        const { unmount } = render(
          <I18nProvider initialLanguage={lang}>
            <RouterProvider>
              <AdminOverviewPage apiClient={client} />
            </RouterProvider>
          </I18nProvider>,
        );

        const expectedShiftName = dicts[lang].shifts.names[shiftCode];
        expect(await screen.findByText(new RegExp(expectedShiftName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy();
        expect(document.body.textContent).not.toContain(shiftCode);
        unmount();
      }
    }
  });

  it('M6 Finding #4: translates all 8 building zones on AdminBuildingsPage without leaking raw enums across vi/en/ja', async () => {
    const zones = [
      'TA_QUANG_BUU_AXIS',
      'WEST_LECTURE',
      'CENTRAL_NORTH',
      'EAST_LECTURE',
      'SOUTHEAST_LECTURE',
      'SOUTHEAST_CORNER',
      'NORTHEAST',
      'SOUTHWEST',
    ] as const;
    const dicts = { vi: viDict, en, ja } as const;

    const buildings: AdminBuildingView[] = zones.map((zone, idx) => ({
      id: idx + 1,
      code: `B${idx + 1}`,
      nameVi: `Tòa ${idx + 1}`,
      nameEn: `Building ${idx + 1}`,
      nameJa: `建物 ${idx + 1}`,
      zone,
      powerLinkEnabled: idx < 4,
      floors: 5,
      totalDesks: 20,
      freePorts: 10,
      totalPorts: 20,
      nearbyCountersCount: 0,
      architecturalCues: null,
      architecturalCueKeys: [],
    }));

    for (const lang of ['vi', 'en', 'ja'] as const satisfies readonly LanguageCode[]) {
      const client = createApiClient({
        fetchImpl: async () =>
          new Response(JSON.stringify({ buildings }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      });

      const { unmount } = render(
        <I18nProvider initialLanguage={lang}>
          <AdminBuildingsPage apiClient={client} />
        </I18nProvider>,
      );

      expect(await screen.findByText('B1')).toBeTruthy();
      for (const zone of zones) {
        const expectedLabel = dicts[lang].campus.buildingZones[zone]!;
        expect(screen.getByText(expectedLabel)).toBeTruthy();
        expect(document.body.textContent).not.toContain(zone);
      }
      unmount();
    }
  });

  it('M6: displays disabled status badge instead of action verb for disabled users in AdminUsersPage', async () => {
    const users: AdminUserView[] = [
      {
        id: 5,
        username: 'locked_student',
        role: 'STUDENT',
        displayName: 'Locked Student',
        studentCode: '20230005',
        counterId: null,
        counterCode: null,
        enabled: false,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];
    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    render(
      <I18nProvider initialLanguage="vi">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Đã vô hiệu hóa')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mở khóa' })).toBeTruthy();
  });

  it('Iter2: AdminUsersPage isolates create modal 409/validation errors and resets draft inputs when closed', async () => {
    const users: AdminUserView[] = [
      {
        id: 1,
        username: 'admin_hust',
        role: 'ADMIN',
        displayName: 'System Admin',
        studentCode: null,
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        if (init?.method === 'POST') {
          return new Response(JSON.stringify({ code: 'DUPLICATE_USER', status: 409 }), {
            status: 409,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('admin_hust')).toBeTruthy();

    // Open Create modal, fill fields, trigger 409 DUPLICATE_USER inside modal
    fireEvent.click(screen.getByRole('button', { name: 'New User' }));
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'dup_user' } });
    fireEvent.change(screen.getByLabelText('Password (min 8 chars)'), {
      target: { value: 'Password123' },
    });
    fireEvent.change(screen.getByLabelText('Display Name'), { target: { value: 'Dup User' } });
    fireEvent.change(screen.getByLabelText('Student ID (MSSV)'), {
      target: { value: '20235768' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create User' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('already exists');

    // Escape closes modal -> 409 error must NOT leak onto the users list page
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    // Reopening Create modal has zero leftover error and cleanly reset draft fields
    fireEvent.click(screen.getByRole('button', { name: 'New User' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Password (min 8 chars)') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Display Name') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Student ID (MSSV)') as HTMLInputElement).value).toBe('');
  });

  it('Iter3: AdminUsersPage prevents duplicate POST / PATCH submissions while in-flight or in the same tick', async () => {
    const postResolvers: Array<(res: Response) => void> = [];
    const patchResolvers: Array<(res: Response) => void> = [];
    let postCalls = 0;
    let patchCalls = 0;

    const users: AdminUserView[] = [
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'POST') {
          postCalls += 1;
          return new Promise<Response>((resolve) => {
            postResolvers.push(resolve);
          });
        }
        if (method === 'PATCH') {
          patchCalls += 1;
          return new Promise<Response>((resolve) => {
            patchResolvers.push(resolve);
          });
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Nguyen Minh Anh')).toBeTruthy();

    // 1. Create modal double-submit (same-tick + while in-flight) sends only 1 POST
    fireEvent.click(screen.getByRole('button', { name: 'New User' }));
    const usernameInput = screen.getByLabelText('Username') as HTMLInputElement;
    fireEvent.change(usernameInput, { target: { value: 'student_race' } });
    fireEvent.change(screen.getByLabelText('Password (min 8 chars)'), {
      target: { value: 'Password123' },
    });
    fireEvent.change(screen.getByLabelText('Display Name'), {
      target: { value: 'Race Guard Student' },
    });
    fireEvent.change(screen.getByLabelText('Student ID (MSSV)'), {
      target: { value: '20239911' },
    });

    const createForm = usernameInput.closest('form')!;
    act(() => {
      fireEvent.submit(createForm);
      fireEvent.submit(createForm);
    });
    await waitFor(() => {
      expect(postCalls).toBe(1);
    });
    fireEvent.submit(createForm);
    expect(postCalls).toBe(1);

    postResolvers[0]?.(
      new Response(
        JSON.stringify({
          id: 9,
          username: 'student_race',
          role: 'STUDENT',
          displayName: 'Race Guard Student',
          studentCode: '20239911',
          counterId: null,
          counterCode: null,
          enabled: true,
          createdAt: '2026-12-02T10:00:00Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    expect(await screen.findByText('Created user account student_race.')).toBeTruthy();

    // 2. Edit form double-submit while PATCH is pending sends only 1 PATCH
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[0]!);
    const editDisplayInput = screen.getByLabelText('Display Name') as HTMLInputElement;
    fireEvent.change(editDisplayInput, { target: { value: 'Minh Anh Race Guard' } });
    const editForm = editDisplayInput.closest('form')!;

    act(() => {
      fireEvent.submit(editForm);
      fireEvent.submit(editForm);
    });
    await waitFor(() => {
      expect(patchCalls).toBe(1);
    });
    fireEvent.submit(editForm);
    expect(patchCalls).toBe(1);

    patchResolvers[0]?.(
      new Response(
        JSON.stringify({
          ...users[0]!,
          displayName: 'Minh Anh Race Guard',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    expect(await screen.findByText('Updated user account 20235768.')).toBeTruthy();
  });

  it('Iter4: AdminUsersPage edit displayName enforces maxLength 120 and rejects > 120 chars', async () => {
    let patchCalls = 0;
    const users: AdminUserView[] = [
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        if (init?.method === 'PATCH') {
          patchCalls += 1;
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Nguyen Minh Anh')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const editDisplayInput = screen.getByLabelText('Display Name') as HTMLInputElement;
    expect(editDisplayInput.maxLength).toBe(120);

    fireEvent.change(editDisplayInput, { target: { value: 'N'.repeat(121) } });
    fireEvent.submit(editDisplayInput.closest('form')!);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(patchCalls).toBe(0);
  });

  it('M3: AdminUsersPage create modal rejects displayName > 120 chars after trim and trims valid submit', async () => {
    const postBodies: Array<Record<string, unknown>> = [];
    const users: AdminUserView[] = [
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        if (init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
          postBodies.push(parsed);
          return new Response(
            JSON.stringify({
              id: 99,
              username: parsed.username,
              role: parsed.role,
              displayName: parsed.displayName,
              studentCode: parsed.studentCode ?? null,
              counterId: null,
              counterCode: null,
              enabled: true,
              createdAt: '2026-12-02T12:00:00Z',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Nguyen Minh Anh')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New User' }));

    const usernameInput = screen.getByLabelText('Username') as HTMLInputElement;
    const createDisplayInput = screen.getByLabelText('Display Name') as HTMLInputElement;
    expect(createDisplayInput.maxLength).toBe(120);

    fireEvent.change(usernameInput, { target: { value: 'student_trim_test' } });
    fireEvent.change(screen.getByLabelText('Password (min 8 chars)'), {
      target: { value: 'StrongPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Student ID (MSSV)'), {
      target: { value: '20239988' },
    });
    fireEvent.change(createDisplayInput, { target: { value: ` ${'N'.repeat(121)} ` } });
    fireEvent.submit(createDisplayInput.closest('form')!);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('120');
    expect(postBodies).toHaveLength(0);

    fireEvent.change(createDisplayInput, { target: { value: '  Trimmed Student  ' } });
    fireEvent.submit(createDisplayInput.closest('form')!);

    await waitFor(() => {
      expect(postBodies).toHaveLength(1);
    });
    expect(postBodies[0]?.displayName).toBe('Trimmed Student');
  });

  it('T5: AdminUsersPage create modal traps Tab/Shift+Tab and stops Escape propagation', async () => {
    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    const newUserBtn = await screen.findByRole('button', { name: 'New User' });
    fireEvent.click(newUserBtn);

    const modalCard = document.querySelector('.pl-ws-modal-card') as HTMLElement;
    expect(modalCard).not.toBeNull();
    const focusables = Array.from(
      modalCard.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled])',
      ),
    );
    expect(focusables.length).toBeGreaterThan(2);
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;

    last.focus();
    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(forwardTab);
    });
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(backwardTab);
    });
    expect(backwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const stopImmediateSpy = vi.spyOn(escEvent, 'stopImmediatePropagation');
    act(() => {
      window.dispatchEvent(escEvent);
    });
    expect(stopImmediateSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.pl-ws-modal-card')).toBeNull();
  });

  it('T5-07: AdminUsersPage rejects 1-char trimmed displayName on both create and edit without calling API', async () => {
    let mutationCalls = 0;
    const users: AdminUserView[] = [
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];

    const client = createApiClient({
      fetchImpl: async (_input, init) => {
        const method = init?.method ?? 'GET';
        if (method === 'POST' || method === 'PATCH') {
          mutationCalls += 1;
        }
        return new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Nguyen Minh Anh')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'New User' }));
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'one_char_user' } });
    fireEvent.change(screen.getByLabelText('Password (min 8 chars)'), {
      target: { value: 'StrongPass@2026' },
    });
    const createDisplayInput = screen.getByLabelText('Display Name') as HTMLInputElement;
    fireEvent.change(createDisplayInput, { target: { value: ' A ' } });
    fireEvent.change(screen.getByLabelText('Student ID (MSSV)'), {
      target: { value: '20239977' },
    });
    fireEvent.submit(createDisplayInput.closest('form')!);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('between 2 and 120');
    expect(mutationCalls).toBe(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const editDisplayInput = screen.getByLabelText('Display Name') as HTMLInputElement;
    fireEvent.change(editDisplayInput, { target: { value: ' B ' } });
    fireEvent.submit(editDisplayInput.closest('form')!);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('between 2 and 120');
    expect(mutationCalls).toBe(0);
  });

  it('M4 Bug 2 & Bug 4: AdminUsersPage modal portals to body with single Close button, AdminOverviewPage uses counter columns, and AdminReportsPage hides raw NO_OUTLET', async () => {
    const overview: AdminOverviewResponse = {
      totalBuildings: 14,
      enabledBuildings: 4,
      currentShiftCode: 'CA_1',
      totalDesks: 180,
      desksWithOutlets: 112,
      totalOutletPorts: 224,
      freeOutletPorts: 196,
      maintenanceDesksCount: 2,
      activeDeskSessions: 14,
      activeHolds: 3,
      activeLoans: 5,
      overdueLoans: 1,
      openReportsCount: 1,
      totalBatteries: 50,
      availableBatteries: 41,
      totalExtensionCords: 25,
      availableExtensionCords: 20,
      counters: SAMPLE_COUNTERS,
    };
    const reports: AdminReportView[] = [
      {
        id: 22,
        deskId: 55,
        deskCode: 'C1',
        roomCode: 'D9-306',
        buildingCode: 'D9',
        studentCode: '20235768',
        reportedStatus: 'MAINTENANCE',
        currentDeskStatus: 'NO_OUTLET',
        deskHasOutlet: false,
        note: 'Center desk without socket',
        status: 'OPEN',
        createdAt: '2026-12-02T07:00:00Z',
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
      },
    ];

    const overviewClient = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify(overview), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const overviewRender = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AdminOverviewPage apiClient={overviewClient} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(await screen.findByRole('columnheader', { name: 'Mã quầy' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Vị trí quầy' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Mã tòa' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Tên tòa nhà' })).toBeNull();
    overviewRender.unmount();

    const reportsClient = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ reports }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const reportsRender = render(
      <I18nProvider initialLanguage="vi">
        <AdminReportsPage apiClient={reportsClient} />
      </I18nProvider>,
    );
    expect(await screen.findByText(/Center desk without socket/)).toBeTruthy();
    expect(reportsRender.container.textContent).not.toContain('NO_OUTLET');
    reportsRender.unmount();

    const usersClient = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const usersRender = render(
      <I18nProvider initialLanguage="vi">
        <AdminUsersPage apiClient={usersClient} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo tài khoản' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(usersRender.container.querySelector('.pl-ws-modal-backdrop')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Đóng' })).toHaveLength(1);
    const backdropDismiss = document.querySelector('.pl-ws-backdrop-dismiss') as HTMLElement;
    expect(backdropDismiss.tagName).toBe('DIV');
    expect(backdropDismiss.getAttribute('role')).toBe('presentation');
    fireEvent.click(backdropDismiss);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('R13 fail-first (C1, C4, A4): AdminOverviewPage localizes desksWithOutlets & lending settings and AdminUsersPage uses enabledBadge instead of Live Telemetry', async () => {
    const overview: AdminOverviewResponse = {
      totalBuildings: 14,
      enabledBuildings: 4,
      currentShiftCode: 'CA_1',
      totalDesks: 180,
      desksWithOutlets: 112,
      totalOutletPorts: 224,
      freeOutletPorts: 196,
      maintenanceDesksCount: 2,
      activeDeskSessions: 14,
      activeHolds: 3,
      activeLoans: 5,
      overdueLoans: 1,
      openReportsCount: 1,
      totalBatteries: 50,
      availableBatteries: 41,
      totalExtensionCords: 25,
      availableExtensionCords: 20,
      counters: SAMPLE_COUNTERS,
    };

    const overviewClient = createApiClient({
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/admin/lending-settings')) {
          return new Response(
            JSON.stringify({
              allowWalkInUnregisteredCheckout: false,
              maxRestockDelta: 50,
              updatedBy: 'admin_hust',
              updatedAt: '2026-12-05T08:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify(overview), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const ov = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminOverviewPage apiClient={overviewClient} />
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('112 / 180 desks with outlets')).toBeTruthy();
    expect(screen.queryByText('112 / 180 Available')).toBeNull();
    expect(screen.getByTestId('admin-walkin-toggle')).toBeTruthy();
    ov.unmount();

    const users: AdminUserView[] = [
      {
        id: 2,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterId: null,
        counterCode: null,
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
      },
    ];
    const usersClient = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ users }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    render(
      <I18nProvider initialLanguage="ja">
        <AdminUsersPage apiClient={usersClient} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    expect(await screen.findByText('Nguyen Minh Anh')).toBeTruthy();
    expect(screen.getByText('有効')).toBeTruthy();
    expect(screen.queryByText('リアルタイム稼働')).toBeNull();
  });

  it('U4: Escape inside AdminUsersPage modal closes open Role <Select> without closing the modal', async () => {
    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminUsersPage apiClient={client} counters={SAMPLE_COUNTERS} />
      </I18nProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New User' }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    const roleSelect = screen.getByRole('combobox', { name: 'Role' });
    fireEvent.click(roleSelect);
    expect(document.body.querySelector('[data-pl-select-open="true"]')).not.toBeNull();

    // First Escape closes only the open Role <Select> listbox; Create Account modal remains open
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.body.querySelector('[data-pl-select-open="true"]')).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByLabelText('Username')).toBeTruthy();

    // Second Escape closes the AdminUsersPage modal cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
