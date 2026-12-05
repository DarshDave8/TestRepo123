// Transcribed from the photograph supplied 2026-11-03. Replaces CkycSearchPhaseService everywhere.
import { Injectable, signal } from '@angular/core';
import { SearchAttemptedPhase } from '../constants/ckyc-onboarding.constants';
import { ILeadDetails } from 'src/app/nri/workflow/models/lead.model';
@Injectable({
  providedIn: 'root',
})
// CkycSharedStateService: small app-wide store for values every CKYC screen and service needs: which phase we are
// in (DV or Profile Creation), the lead, and a few flags. Pattern: private writable signal + public read-only
// signal + a setter, so only explicit setter calls can change a value.
export class CkycSharedStateService {
  // private signals holding the values
  private readonly _searchAttemptedPhase = signal<SearchAttemptedPhase | null>(null);
  private readonly _leadId = signal<string | null>(null); // was string | null | undefined; undefined can never be set
  private readonly _isManualVerificationEnabled = signal<boolean>(false);
  private readonly _isDvCkycSubmitEnabled = signal<boolean>(false);
  private readonly _leadDetails = signal<ILeadDetails | null>(null);
  private readonly _isCkycConsentChecked = signal<boolean>(false);
  // read-only versions exposed to other services
  readonly searchAttemptedPhase = this._searchAttemptedPhase.asReadonly();
  readonly leadId = this._leadId.asReadonly();
  readonly isManualVerificationEnabled = this._isManualVerificationEnabled.asReadonly();
  readonly isDvCkycSubmitEnabled = this._isDvCkycSubmitEnabled.asReadonly();
  readonly leadDetails = this._leadDetails.asReadonly();
  readonly isCkycConsentChecked = this._isCkycConsentChecked.asReadonly();
  // setters used by other services
  // Phase decides which AUTH_CONFIG list is used and is sent with every CKYC call.
  setSearchAttemptedPhase(phase: SearchAttemptedPhase): void {
    this._searchAttemptedPhase.set(phase);
  }
  setLeadId(newLeadId: string | null) {
    this._leadId.set(newLeadId);
  }
  // Turned on when CKYC cannot be completed (no record, no auth mode, all modes failed), so the user can verify manually.
  setManualVerificationEnabled(status: boolean) {
    this._isManualVerificationEnabled.set(status);
  }
  // Enables the DV "Submit CKYC" button.
  setIsDvCkycSubmitEnabled(currentStatus: boolean) {
    this._isDvCkycSubmitEnabled.set(currentStatus);
  }
  setLeadDetails(currentLead: ILeadDetails) {
    this._leadDetails.set(currentLead);
  }
  // The "none of these records belong to the customer" checkbox; read by ckycDvSubmit() in the flow service.
  setIsCkycConsentChecked(isChecked: boolean) {
    this._isCkycConsentChecked.set(isChecked);
  }
  // App-wide, so nothing here dies with a screen: the screen that owns the flow (DV flow, or the onboarding
  // screen in Profile Creation) calls this when it closes, so the next lead starts clean.
  // Puts every value back to its start value.
  reset(): void {
    this._searchAttemptedPhase.set(null);
    this._leadId.set(null);
    this._isManualVerificationEnabled.set(false);
    this._isDvCkycSubmitEnabled.set(false);
    this._leadDetails.set(null);
    this._isCkycConsentChecked.set(false);
  }
}
