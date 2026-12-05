import { signal } from '@angular/core';
import { CkycFlowStep } from './models/ckyc-onboarding.model';

// Tiny helper that holds the current flow step ('search' first). Created with "new" inside CkycFlowStateService
// (not injected), so each flow service has its own step. Components read the step through the flow service.
export class CkycStepManager {
  private readonly current = signal<CkycFlowStep>('search');
  readonly step = this.current.asReadonly();

  // Switches the screen; nothing else happens here (no checks, no side effects).
  goTo(step: CkycFlowStep): void {
    this.current.set(step);
  }
}
