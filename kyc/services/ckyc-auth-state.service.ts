import { Injectable, inject, signal, computed } from '@angular/core';
import { defer, Observable, of, Subject } from 'rxjs';
import { catchError, finalize, map, takeUntil } from 'rxjs/operators';
import { CkycOnboardingService } from './ckyc-onboarding.service';
import {
  AuthenticationMode,
  AuthFactor,
  CKYC_OTP_TTL_SECONDS,
  CKYC_OTP_MAX_RESENDS,
  SearchAttemptedPhase,
  AUTH_CONFIG,
  AUTH_FACTOR_LABELS,
  AUTH_MODE_LABELS,
  ModeConfiguration,
  CKYC_ERROR_MESSAGES,
} from '../constants/ckyc-onboarding.constants';
import {
  AuthDomainState,
  ICkycAuthNodeConfig,
  ITriggerConsentRequest,
  IValidateConsentRequest,
  OtpDomainState,
} from '../models/ckyc-onboarding.model';
import { CkycFlowStateService } from './ckyc-flow-state.service';
import { CkycSharedStateService } from './ckyc-shared-state.service';
import { OtpIdentifier } from '../models/ckyc-consent-request.model';
import { ckycErrorMessage } from '../utils/ckyc-error.util';

const INITIAL_AUTH_STATE: AuthDomainState = { loading: false, attemptId: null, error: null };
const INITIAL_OTP_STATE: OtpDomainState = {
  generated: false,
  expiresAt: null,
  hasMobileNumber: false,
  hasEmailAddress: false,
  successMessage: null,
  lastAttemptedAt: null,
};

// Override the legacy AUTH_CONFIG limits here so no other file needs to change.
// null = unlimited; profileOtpRetries excludes the first trigger request.
const AUTH_RETRY_POLICY: {
  profileOtpRetries: number | null;
  manualValidateAttempts: number | null;
  faceValidateAttempts: number | null;
} = {
  profileOtpRetries: 3,
  manualValidateAttempts: null,
  faceValidateAttempts: null,
};

@Injectable({ providedIn: 'root' })
export class CkycAuthStateService {
  private readonly ckycSharedStateService = inject(CkycSharedStateService);
  private readonly ckycApi = inject(CkycOnboardingService);
  private readonly flow = inject(CkycFlowStateService);
  private readonly cancelConsent$ = new Subject<void>();
  private session = 0;

  readonly authState = signal<AuthDomainState>(INITIAL_AUTH_STATE);
  readonly otpState = signal<OtpDomainState>(INITIAL_OTP_STATE);

  private readonly availableMethods = signal<readonly ICkycAuthNodeConfig[]>([]);
  private readonly selectedMethod = signal<ICkycAuthNodeConfig | null>(null);
  readonly currentNode = this.selectedMethod.asReadonly();
  readonly selectableNodes = computed(() => this.availableMethods().filter((method) => method.selectable));
  readonly awaitingSelection = computed(() => !this.currentNode() && this.selectableNodes().length > 0);
  readonly authNodes = computed<readonly ICkycAuthNodeConfig[]>(() => {
    const selected = this.currentNode();
    return selected ? [selected] : this.availableMethods();
  });
  readonly activeScreenMode = computed(() => this.currentNode()?.mode ?? null);
  readonly reachedModes = computed<readonly AuthenticationMode[]>(() => {
    const mode = this.activeScreenMode();
    return mode === null ? [] : [mode];
  });
  readonly isBusy = computed(() => this.authState().loading || this.currentNode()?.status === 'IN_PROGRESS');
  readonly awaitingUserTrigger = computed(() => {
    const method = this.currentNode();
    if (!method?.requiresTrigger) return false;
    if (method.status === 'PENDING') return this.canSend(method);
    if (method.status !== 'FAILED' || method.triggerSuccess !== false) return false;
    return this.canSend(method);
  });
  private readonly _startFailedMatchKey = signal<string | null>(null);
  readonly startFailedMatchKey = this._startFailedMatchKey.asReadonly();

  loadApplicableModes(
    enquiryId: string,
    enquiryResponseId: string,
    leadId: string | null,
    phase: SearchAttemptedPhase,
  ): Observable<boolean> {
    return defer(() => {
      this.resetAuth();
      const session = this.session;
      let settled = false;
      this.authState.update((s) => ({ ...s, loading: true }));
      const fail = (error: string): false => {
        settled = true;
        if (session === this.session) this.authState.update((s) => ({ ...s, loading: false, error }));
        return false;
      };
      return defer(() => this.ckycApi.getApplicableAuthenticationModes({
        enquiryId,
        enquiryResponseId,
        leadId,
        searchAttemptedPhase: phase,
      })).pipe(
        map((res) => {
          if (!res?.success || !res.body?.attemptId) {
            return fail(ckycErrorMessage(res, CKYC_ERROR_MESSAGES.AUTH_MODES_LOAD_FAILED));
          }
          const methods = this.buildAvailableMethods(phase, res.body.applicableConsentTypes || []);
          if (!methods.length) return fail(CKYC_ERROR_MESSAGES.NO_AUTH_METHODS);

          this.otpState.update((s) => ({
            ...s,
            hasMobileNumber: res.body.hasMobileNumber,
            hasEmailAddress: res.body.hasEmailAddress,
          }));
          this.availableMethods.set(methods);
          this.selectedMethod.set(methods.find((method) => !method.requiresTrigger) ?? null);
          // Clear discovery loading before the caller starts AUTO validation synchronously.
          settled = true;
          this.authState.set({ loading: false, attemptId: res.body.attemptId, error: null });
          return true;
        }),
        catchError((error) => of(fail(ckycErrorMessage(error, CKYC_ERROR_MESSAGES.AUTH_MODES_LOAD_FAILED)))),
        finalize(() => {
          if (!settled && session === this.session) this.authState.update((s) => ({ ...s, loading: false }));
        }),
        takeUntil(this.cancelConsent$),
      );
    });
  }

  // Existing enquiry component calls this after discovery. No queue is started.
  startQueue(): boolean {
    if (this.awaitingSelection()) return true;
    const method = this.currentNode();
    if (!method) {
      this.authState.update((s) => ({ ...s, error: CKYC_ERROR_MESSAGES.NO_AUTH_METHODS }));
      return false;
    }
    if (!method.requiresTrigger && method.status === 'PENDING') this.validate().subscribe();
    return true;
  }

  triggerPickedNode(nodeId: string): boolean {
    if (!this.awaitingSelection() || this.isBusy()) return false;
    const method = this.selectableNodes().find((item) => item.id === nodeId);
    if (!method) return false;
    this.selectedMethod.set(method);
    this.triggerConsent().subscribe();
    return true;
  }

  triggerConsent(): Observable<boolean> {
    return defer(() => {
      const method = this.currentNode();
      const attemptId = this.authState().attemptId;
      if (!method || !attemptId || this.isBusy() || !this.canSend(method)) return of(false);
      const session = this.session;
      const isOtp = method.mode === AuthenticationMode.OTP;
      const isResend = isOtp && this.otpState().generated;
      if (isResend && (this.otpState().expiresAt ?? 0) > Date.now()) return of(false);
      const payload = {
        attemptId,
        consentType: method.mode,
        leadId: this.ckycSharedStateService.leadId(),
        authFactor: method.subType,
        searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase(),
      } as ITriggerConsentRequest;

      this.authState.update((s) => ({ ...s, error: null }));
      this.updateSelected({ status: 'IN_PROGRESS', lastError: null });
      return defer(() => this.ckycApi.triggerConsent(payload)).pipe(
        map((response) => {
          if (isOtp) {
            // The latest trigger response contains delivery flags not yet declared in the repo model.
            const body = response?.body as {
              timeStamp?: string;
              emailOtpTriggered?: boolean;
              mobileOtpTriggered?: boolean;
            } | undefined;
            this.otpState.update((s) => ({
              ...s,
              hasEmailAddress: body?.emailOtpTriggered ?? s.hasEmailAddress,
              hasMobileNumber: body?.mobileOtpTriggered ?? s.hasMobileNumber,
              lastAttemptedAt: this.parseTimestamp(body?.timeStamp),
            }));
          }
          if (!response?.success) {
            return this.onTriggerFailure(ckycErrorMessage(response, CKYC_ERROR_MESSAGES.CONSENT_TRIGGER_FAILED(method.label)));
          }
          this.updateSelected({
            status: 'SUCCESS',
            triggerSuccess: true,
            validateSuccess: null,
            lastError: null,
            resendCount: method.resendCount + (isResend ? 1 : 0),
          });
          if (isOtp) {
            this.otpState.update((s) => ({
              ...s,
              generated: true,
              expiresAt: Date.now() + CKYC_OTP_TTL_SECONDS * 1000,
              successMessage: response.messages?.join(', ') || null,
            }));
          }
          return true;
        }),
        catchError((error) => {
          if (isOtp) {
            this.otpState.update((s) => ({ ...s, lastAttemptedAt: this.parseTimestamp(error?.error?.body?.timeStamp) }));
          }
          return of(this.onTriggerFailure(ckycErrorMessage(error, CKYC_ERROR_MESSAGES.CONSENT_TRIGGER_FAILED(method.label))));
        }),
        finalize(() => {
          if (session === this.session && this.currentNode()?.status === 'IN_PROGRESS') this.selectedMethod.set(method);
        }),
        takeUntil(this.cancelConsent$),
      );
    });
  }

  // Both retry entry points share triggerConsent, including its busy check and resend accounting.
  triggerAwaitingNode(): Observable<boolean> {
    return defer(() => this.awaitingUserTrigger() ? this.triggerConsent() : of(false));
  }

  resendOtp(): Observable<boolean> {
    return defer(() => this.currentNode()?.mode === AuthenticationMode.OTP && this.otpState().generated
      ? this.triggerConsent()
      : of(false));
  }

  canValidate(method: ICkycAuthNodeConfig): boolean {
    const selected = this.currentNode();
    if (!selected || selected.id !== method.id || selected.validateSuccess === true) return false;
    if (!this.hasAttemptsLeft(selected.validateAttemptCount, selected.maxValidateAttempts)) return false;
    if (selected.mode === AuthenticationMode.OTP) return this.otpState().generated;
    return selected.status === 'SUCCESS' || (!selected.requiresTrigger && selected.status === 'PENDING');
  }

  validate(otp?: string, otpIdentifier?: OtpIdentifier): Observable<boolean> {
    return defer(() => {
      const method = this.currentNode();
      const attemptId = this.authState().attemptId;
      if (!method || !attemptId || this.isBusy() || !this.canValidate(method)) return of(false);
      const session = this.session;
      const isOtp = method.mode === AuthenticationMode.OTP;
      if (isOtp && (!otp || !otpIdentifier)) return of(false);
      const fallback = isOtp ? CKYC_ERROR_MESSAGES.OTP_VERIFY_FAILED : CKYC_ERROR_MESSAGES.CONSENT_VALIDATE_FAILED;
      const request: IValidateConsentRequest = {
        attemptId,
        consentType: method.mode,
        leadId: this.ckycSharedStateService.leadId(),
        consentData: otp ? { otp, otpIdentifier } : {},
        searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase()!,
      };
      this.authState.update((s) => ({ ...s, loading: true, error: null }));
      if (!method.requiresTrigger) this.updateSelected({ status: 'IN_PROGRESS', lastError: null });
      const fail = (message: string): false => {
        this.updateSelected({
          status: method.requiresTrigger ? method.status : 'SUCCESS',
          validateSuccess: false,
          validateAttemptCount: method.validateAttemptCount + 1,
          lastError: message,
        });
        if (!isOtp) this.authState.update((s) => ({ ...s, error: message }));
        return false;
      };
      return defer(() => this.ckycApi.validateConsent(request)).pipe(
        map((response) => {
          if (!response?.success) return fail(ckycErrorMessage(response, fallback));
          this.updateSelected({ status: 'SUCCESS', validateSuccess: true, lastError: null });
          this.flow.activeMatchSelection.update((selection) =>
            selection ? { ...selection, attemptId: response.body.attemptId } : selection,
          );
          this.flow.emitValidatedDetails(response.body);
          return true;
        }),
        catchError((error) => of(fail(ckycErrorMessage(error, fallback)))),
        finalize(() => {
          if (session !== this.session) return;
          if (!method.requiresTrigger && this.currentNode()?.status === 'IN_PROGRESS') this.selectedMethod.set(method);
          this.authState.update((s) => ({ ...s, loading: false }));
        }),
        takeUntil(this.cancelConsent$),
      );
    });
  }

  cancelConsentFlow(): void {
    this.resetAuth();
    this.flow.returnToEnquiryReceived();
  }

  resetAuth(): void {
    this.session++;
    this.cancelConsent$.next();
    this.availableMethods.set([]);
    this.selectedMethod.set(null);
    this._startFailedMatchKey.set(null);
    this.authState.set(INITIAL_AUTH_STATE);
    this.otpState.set(INITIAL_OTP_STATE);
  }

  markStartFailed(matchKey: string): void {
    this._startFailedMatchKey.set(matchKey);
  }

  private buildAvailableMethods(phase: SearchAttemptedPhase, applicableModes: readonly AuthenticationMode[]): ICkycAuthNodeConfig[] {
    const methods: ICkycAuthNodeConfig[] = [];
    for (const config of AUTH_CONFIG[phase] ?? []) {
      if (!config.enabled || !applicableModes.includes(config.mode)) continue;
      const factors = config.factors;
      const enabledFactors = factors ? Object.values(AuthFactor).filter((factor) => factors[factor]) : [null];
      for (const factor of enabledFactors) {
        methods.push(this.buildMethod(config, phase, factor, methods.length));
      }
    }
    return methods;
  }

  private buildMethod(config: ModeConfiguration, phase: SearchAttemptedPhase, subType: AuthFactor | null, order: number): ICkycAuthNodeConfig {
    const { mode } = config;
    const requiresTrigger = mode !== AuthenticationMode.CONSENT_AVAILABLE;
    const profileOtp = phase === SearchAttemptedPhase.PROFILE_CREATION && mode === AuthenticationMode.OTP;
    const profileRetries = AUTH_RETRY_POLICY.profileOtpRetries;
    return {
      id: subType ? `${mode}_${subType}` : mode,
      mode,
      subType,
      label: subType ? `${AUTH_MODE_LABELS[mode]} ${AUTH_FACTOR_LABELS[subType]}` : AUTH_MODE_LABELS[mode],
      // Retained for the existing model; order does not control execution.
      order,
      status: 'PENDING',
      requiresTrigger,
      autoTrigger: !requiresTrigger,
      selectable: requiresTrigger,
      triggerSuccess: null,
      validateSuccess: null,
      triggerAttemptCount: 0,
      maxTriggerAttempts: profileOtp ? (profileRetries === null ? null : profileRetries + 1) : config.maxTriggerAttempts,
      validateAttemptCount: 0,
      maxValidateAttempts: mode === AuthenticationMode.MANUAL ? AUTH_RETRY_POLICY.manualValidateAttempts
        : mode === AuthenticationMode.FACEAUTH ? AUTH_RETRY_POLICY.faceValidateAttempts : config.maxValidateAttempts,
      resendCount: 0,
      maxResends: mode === AuthenticationMode.OTP ? config.maxResends ?? CKYC_OTP_MAX_RESENDS : null,
      lastError: null,
    };
  }

  private canSend(method: ICkycAuthNodeConfig): boolean {
    if (!method.requiresTrigger || method.validateSuccess === true || method.status === 'IN_PROGRESS') return false;
    if (method.mode === AuthenticationMode.OTP && this.otpState().generated) {
      return this.hasAttemptsLeft(method.resendCount, method.maxResends);
    }
    return (method.status === 'PENDING' || method.status === 'FAILED') &&
      this.hasAttemptsLeft(method.triggerAttemptCount, method.maxTriggerAttempts);
  }

  private onTriggerFailure(message: string): false {
    const method = this.currentNode();
    if (!method) return false;
    this.updateSelected({ status: 'FAILED', triggerSuccess: false, triggerAttemptCount: method.triggerAttemptCount + 1, lastError: message });
    if (method.mode === AuthenticationMode.OTP) this.otpState.update((s) => ({ ...s, successMessage: null }));
    this.authState.update((s) => ({ ...s, error: message }));
    return false;
  }

  private updateSelected(patch: Partial<ICkycAuthNodeConfig>): void {
    this.selectedMethod.update((method) => method ? { ...method, ...patch } : null);
  }

  private hasAttemptsLeft(used: number, max: number | null): boolean {
    return max === null || used < max;
  }

  private parseTimestamp(value?: string): number | null {
    const timestamp = Date.parse(value ?? '');
    return Number.isFinite(timestamp) ? timestamp : null;
  }
}
