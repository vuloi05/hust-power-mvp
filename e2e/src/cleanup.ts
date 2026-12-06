import type { HttpClient } from "./client.js";

export interface TrackedHold {
  holdId: number;
  studentCode: string;
  bearerToken?: string;
}

export interface TrackedDeskSession {
  deskId: number;
  studentCode: string;
  sessionId?: number;
  bearerToken?: string;
}

export interface TrackedLoan {
  loanId: number;
  counterId: number;
}

export interface CleanupError {
  kind: "hold" | "desk" | "loan";
  id: number;
  status: number;
  detail: string;
}

export interface CleanupSummary {
  cancelledHolds: number;
  leftDesks: number;
  returnedLoans: number;
  errors: CleanupError[];
}

export class TestTracker {
  private readonly holds: TrackedHold[] = [];
  private readonly deskSessions: TrackedDeskSession[] = [];
  private readonly loans: TrackedLoan[] = [];

  trackHold(hold: TrackedHold): void {
    if (!this.holds.some((item) => item.holdId === hold.holdId)) {
      this.holds.push(hold);
    }
  }

  trackDeskSession(session: TrackedDeskSession): void {
    if (
      !this.deskSessions.some(
        (item) => item.deskId === session.deskId && item.studentCode === session.studentCode,
      )
    ) {
      this.deskSessions.push(session);
    }
  }

  trackLoan(loan: TrackedLoan): void {
    if (!this.loans.some((item) => item.loanId === loan.loanId)) {
      this.loans.push(loan);
    }
  }

  untrackLoan(loanId: number): void {
    this.removeByPredicate(this.loans, (item) => item.loanId === loanId);
  }

  clear(): void {
    this.holds.length = 0;
    this.deskSessions.length = 0;
    this.loans.length = 0;
  }

  async cleanupAll(
    client: HttpClient,
    staffToken?: string,
    fallbackAuthToken?: string,
  ): Promise<CleanupSummary> {
    const summary: CleanupSummary = {
      cancelledHolds: 0,
      leftDesks: 0,
      returnedLoans: 0,
      errors: [],
    };

    const holdsToClean = [...this.holds].reverse();
    const loansToClean = [...this.loans].reverse();
    const desksToClean = [...this.deskSessions].reverse();

    const cleanedHoldIds = new Set<number>();
    for (const hold of holdsToClean) {
      try {
        const authToken = hold.bearerToken ?? fallbackAuthToken;
        const res = await client.cancelHold(
          hold.holdId,
          hold.studentCode,
          authToken ? { bearerToken: authToken } : {},
        );
        if (res.status === 200) {
          summary.cancelledHolds += 1;
          cleanedHoldIds.add(hold.holdId);
        } else if (res.status === 404 || res.status === 409) {
          cleanedHoldIds.add(hold.holdId);
        } else {
          summary.errors.push({
            kind: "hold",
            id: hold.holdId,
            status: res.status,
            detail: res.problem?.detail ?? res.rawText,
          });
        }
      } catch (error: unknown) {
        summary.errors.push({
          kind: "hold",
          id: hold.holdId,
          status: 0,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
    this.removeByPredicate(this.holds, (hold) => cleanedHoldIds.has(hold.holdId));

    if (staffToken && staffToken.length > 0) {
      const cleanedLoanIds = new Set<number>();
      for (const loan of loansToClean) {
        try {
          const res = await client.staffReturn(staffToken, loan.loanId, {
            counterId: loan.counterId,
            conditionNote: "E2E automated cleanup",
            returnedUnitStatus: "AVAILABLE",
          });
          if (res.status === 200) {
            summary.returnedLoans += 1;
            cleanedLoanIds.add(loan.loanId);
          } else if (res.status === 404 || res.status === 409) {
            cleanedLoanIds.add(loan.loanId);
          } else {
            summary.errors.push({
              kind: "loan",
              id: loan.loanId,
              status: res.status,
              detail: res.problem?.detail ?? res.rawText,
            });
          }
        } catch (error: unknown) {
          summary.errors.push({
            kind: "loan",
            id: loan.loanId,
            status: 0,
            detail: error instanceof Error ? error.message : String(error),
          });
        }
      }
      this.removeByPredicate(this.loans, (loan) => cleanedLoanIds.has(loan.loanId));
    } else if (loansToClean.length > 0) {
      // Surface missing staffToken instead of silently leaving active loans behind.
      for (const loan of loansToClean) {
        summary.errors.push({
          kind: "loan",
          id: loan.loanId,
          status: 0,
          detail: "Missing staffToken for tracked loan cleanup",
        });
      }
    }

    const cleanedDeskKeys = new Set<string>();
    for (const desk of desksToClean) {
      try {
        const authToken = desk.bearerToken ?? fallbackAuthToken;
        const res = await client.leaveDesk(
          desk.deskId,
          {
            studentCode: desk.studentCode,
            ...(desk.sessionId !== undefined ? { sessionId: desk.sessionId } : {}),
          },
          authToken ? { bearerToken: authToken } : {},
        );
        const key = `${desk.deskId}:${desk.studentCode}`;
        if (res.status === 200) {
          summary.leftDesks += 1;
          cleanedDeskKeys.add(key);
        } else if (res.status === 404 || res.status === 409) {
          cleanedDeskKeys.add(key);
        } else {
          summary.errors.push({
            kind: "desk",
            id: desk.deskId,
            status: res.status,
            detail: res.problem?.detail ?? res.rawText,
          });
        }
      } catch (error: unknown) {
        summary.errors.push({
          kind: "desk",
          id: desk.deskId,
          status: 0,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
    this.removeByPredicate(
      this.deskSessions,
      (desk) => cleanedDeskKeys.has(`${desk.deskId}:${desk.studentCode}`),
    );

    return summary;
  }

  private removeByPredicate<T>(items: T[], shouldRemove: (item: T) => boolean): void {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i];
      if (item !== undefined && shouldRemove(item)) {
        items.splice(i, 1);
      }
    }
  }
}
