// Screenshot transcription, compared with five additional photographs supplied on 2026-11-03; not a verified application build.
// Refactored to a queue-driven flow: every consent call is a node in authNodes, built from AUTH_CONFIG.
import { Injectable, inject, signal, computed } from '@angular/core';
import { defer, Observable, of, Subject } from 'rxjs';
import { tap, catchError, finalize, map, takeUntil } from 'rxjs/operators';
import { CkycOnboardingService } from './ckyc-onboarding.service';
import {
  CKYC_ERROR_MESSAGES,
  AUTH_CONFIG,
  AUTH_FACTOR_LABELS,
  AUTH_MODE_LABELS,
  AuthenticationMode,
  AuthFactor,
  CKYC_OTP_TTL_SECONDS,
  ModeConfiguration,
  SearchAttemptedPhase,
} from '../constants/ckyc-onboarding.constants';
import { ckycErrorMessage } from '../utils/ckyc-error.util';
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

// Starting values for the two state signals below. resetAuth() puts them back, so every new match starts clean.
// authState: loading flag of the running call, the attemptId the backend gives for this auth attempt, and the
// error shown on the auth screen. otpState: everything the OTP screen needs (sent?, expiry, contact flags, banner).
const INITIAL_AUTH_STATE: AuthDomainState = { loading: false, attemptId: null, error: null };
const INITIAL_OTP_STATE: OtpDomainState = {
  generated: false,
  expiresAt: null,
  lastAttemptedAt: null,
  hasMobileNumber: false,
  hasEmailAddress: false,
  successMessage: null,
};

@Injectable({ providedIn: 'root' })
// CkycAuthStateService: owns the whole authentication step of CKYC for the selected match (enquiry result).
// Big picture for a new developer:
// 1. loadApplicableModes() asks the backend which auth modes (OTP, FACEAUTH, MANUAL, CONSENT_AVAILABLE) are allowed.
// 2. buildLinearQueue() turns those modes + AUTH_CONFIG into a list of "nodes" (one node = one consent call,
//    e.g. FACEAUTH_DOB). The list order is the fallback order.
// 3. Either the first node is sent (startQueue), or, when the nodes are "selectable", the method picker opens and the
//    user chooses one (triggerPickedNode).
// 4. Each node goes trigger (consent call) -> validate (download data / OTP check). Failures count attempts; when a
//    node is used up the queue moves to the next node, or (picker nodes) stops and the user goes Back.
// 5. A successful validate hands the customer details to CkycFlowStateService (emitValidatedDetails).
// Components only read the signals here and call the public methods; they never call the API themselves.
export class CkycAuthStateService {
  private readonly ckycSharedStateService = inject(CkycSharedStateService);
  private readonly ckycApi = inject(CkycOnboardingService);
  private readonly flow = inject(CkycFlowStateService);

  // Fired by resetAuth(): stops every running modes / consent / validate call, including the follow-up calls the
  // queue starts by itself (those outlive the component that started the first one). This is the teardown for
  // the service's own calls: takeUntilDestroyed would never fire, an app-wide service is never destroyed.
  private readonly cancelConsent$ = new Subject<void>();

  // Public state read by the auth screens (loading spinner, error alert, OTP card).
  readonly authState = signal<AuthDomainState>(INITIAL_AUTH_STATE);
  readonly otpState = signal<OtpDomainState>(INITIAL_OTP_STATE);

  // Auth queue for the current match: one node per consent call, in fallback order (built from AUTH_CONFIG).
  private readonly _authNodes = signal<readonly ICkycAuthNodeConfig[]>([]);
  readonly authNodes = this._authNodes.asReadonly();
  // Index of the node the flow is on; null = no queue, every node is used up, or the method picker is open.
  private readonly _currentNodeIndex = signal<number | null>(null);
  // Method picker (AUTH_CONFIG selectable): open until the user picks a node. While open, no node is current.
  private readonly _awaitingSelection = signal(false);
  readonly awaitingSelection = this._awaitingSelection.asReadonly();
  // The nodes the method picker offers, in queue order.
  readonly selectableNodes = computed(() => this._authNodes().filter((node) => node.selectable === true));
  // The node the flow is working on now, looked up from _currentNodeIndex (null when the index is null).
  readonly currentNode = computed<ICkycAuthNodeConfig | null>(() => {
    const index = this._currentNodeIndex();
    return index === null ? null : (this._authNodes()[index] ?? null);
  });
  // The current node waits for the user to send it (autoTrigger false), e.g. the "Trigger OTP" button.
  // FAILED: only a failed send is sent again (Re-trigger), while it has trigger attempts left. A node whose validate
  // failed is not sent again from here: the user goes Back to the enquiries and picks again.
  readonly awaitingUserTrigger = computed(() => {
    const node = this.currentNode();
    if (node === null || node.autoTrigger) return false;
    if (node.status === 'PENDING') return true;
    return (
      node.status === 'FAILED' &&
      node.triggerSuccess === false &&
      this.hasAttemptsLeft(node.triggerAttemptCount, node.maxTriggerAttempts)
    );
  });
  // Modes the flow has reached, in queue order. Each gets its screen, and earlier screens stay visible.
  readonly reachedModes = computed<readonly AuthenticationMode[]>(() => {
    const current = this._currentNodeIndex();
    // A node counts as "reached" once it left PENDING (it was sent) or it is the current one. Set() removes duplicate
    // modes, because one mode can have several factor nodes (FACEAUTH_DOB, FACEAUTH_RELATION, ...).
    const reached = this._authNodes().filter((node) => node.status !== 'PENDING' || node.order === current);
    return [...new Set(reached.map((node) => node.mode))];
  });
  // The last reached mode's screen is the active one: it shows the error message and the Back button.
  readonly activeScreenMode = computed<AuthenticationMode | null>(() => this.reachedModes().at(-1) ?? null);
  // A consent or validate call is running.
  readonly isBusy = computed(
    () => this.authState().loading || this._authNodes().some((node) => node.status === 'IN_PROGRESS'),
  );
  // The match card whose Authenticate did not start (modes did not load, or none is usable). The enquiry list
  // has no auth screen, so that card shows authState.error. Cleared when modes load again and on reset.
  private readonly _startFailedMatchKey = signal<string | null>(null);
  readonly startFailedMatchKey = this._startFailedMatchKey.asReadonly();

  /**
   * Loads the modes the backend allows for this match and builds the auth queue from them.
   * AUTH_CONFIG decides which of those modes are used per phase (Profile Creation: OTP only).
   */
  loadApplicableModes(
    enquiryId: string,
    enquiryResponseId: string,
    leadId: string | null,
    phase: SearchAttemptedPhase,
  ): Observable<boolean> {
    // Start from a clean state: stops calls of an earlier match and clears its queue.
    this.resetAuth();
    this.authState.update((s) => ({ ...s, loading: true, error: null }));
    return this.ckycApi
      .getApplicableAuthenticationModes({
        enquiryId,
        enquiryResponseId,
        leadId,
        searchAttemptedPhase: phase,
      })
      .pipe(
        tap((res) => {
          if (!res?.success) {
            const error = ckycErrorMessage(res, CKYC_ERROR_MESSAGES.AUTH_MODES_LOAD_FAILED);
            this.authState.update((s) => ({ ...s, error }));
            // Backend refused: authentication cannot happen, so the user is allowed to verify the customer manually.
            this.ckycSharedStateService.setManualVerificationEnabled(true);
            return;
          }
          this.otpState.update((s) => ({
            ...s,
            hasMobileNumber: res.body?.hasMobileNumber,
            hasEmailAddress: res.body?.hasEmailAddress,
          }));
          // applicableConsentTypes = the modes the backend allows. The queue keeps only those that AUTH_CONFIG also enables.
          this.buildLinearQueue(phase, res.body?.applicableConsentTypes || []);
          // attemptId ties every later trigger / validate call to this auth attempt; the backend requires it.
          this.authState.update((s) => ({ ...s, attemptId: res.body.attemptId }));
        }),
        // Callers only need to know if the modes loaded: true/false.
        map((res) => Boolean(res?.success)),
        catchError((err) => {
          const error = ckycErrorMessage(err, CKYC_ERROR_MESSAGES.AUTH_MODES_LOAD_FAILED);
          this.authState.update((s) => ({ ...s, error }));
          return of(false);
        }),
        finalize(() => this.authState.update((s) => ({ ...s, loading: false }))),
        // Stop listening when resetAuth() runs (user went Back / screen closed).
        takeUntil(this.cancelConsent$),
      );
  }

  /**
   * Starts this match's queue (after loadApplicableModes): sends the first node when it is autoTrigger,
   * otherwise it waits for the user. Returns false when no node is usable; manual verification is flagged.
   * CONSENT_AVAILABLE (consent already given) is first when the backend returns it: validate is called at once.
   * Method picker open: nothing is sent; the picker waits for the user (see triggerPickedNode).
   */
  startQueue(): boolean {
    // Picker is open: nothing to send now, but the start itself worked, so return true.
    if (this._awaitingSelection()) return true;
    const first = this.currentNode();
    if (!first) {
      this.authState.update((s) => ({ ...s, error: CKYC_ERROR_MESSAGES.NO_AUTH_METHODS }));
      this.ckycSharedStateService.setManualVerificationEnabled(true);
      return false;
    }
    if (first.autoTrigger) {
      this.sendCurrentNode().subscribe();
    }
    return true;
  }

  /**
   * Method picker: makes the picked node current and sends it, the same way the queue sends a node (the call
   * belongs to this service and resetAuth stops it, so it outlives the picker, which closes here).
   * Returns false when the picker is not open or the node is not offered in it.
   */
  triggerPickedNode(nodeId: string): boolean {
    const node = this.findNode(nodeId);
    if (!this._awaitingSelection() || node?.selectable !== true) return false;
    this._awaitingSelection.set(false);
    // node.order is the node's index in _authNodes, so the picked node becomes currentNode().
    this._currentNodeIndex.set(node.order);
    this.authState.update((s) => ({ ...s, error: null }));
    this.sendCurrentNode().subscribe();
    return true;
  }

  /**
   * The current node's first call: the consent call, or, for a node without one (CONSENT_AVAILABLE), validate
   * straight away. That validate shows the node as "Calling"; afterwards the node stays ready, so a failed
   * download is retried with "Download Data".
   */
  private sendCurrentNode(): Observable<boolean> {
    const node = this.currentNode();
    if (!node) return of(false);
    // Normal node: consent call first. Only CONSENT_AVAILABLE has requiresTrigger false and goes straight to validate.
    if (node.requiresTrigger) return this.triggerConsent();
    // defer: the code inside runs only when someone subscribes, so nothing is marked IN_PROGRESS for an unused Observable.
    return defer(() => {
      // IN_PROGRESS keeps isBusy true for the whole call: loadApplicableModes clears authState.loading while
      // this first validate is still running.
      this.updateNode(node.id, { status: 'IN_PROGRESS', lastError: null });
      return this.validate();
    }).pipe(
      finalize(() => {
        if (this.findNode(node.id)?.status === 'IN_PROGRESS') this.updateNode(node.id, { status: 'SUCCESS' });
      }),
    );
  }

  /**
   // (Read together with onTriggerSuccess / onTriggerFailure below: they decide what happens after the response.)
   * Sends the consent call for the current node.
   * - Success: the node waits for validation ("Download Data" / OTP entry).
   * - Failure: retried by the user while the node has trigger attempts left, otherwise the queue moves on
   *   (and sends the next node itself when that node is autoTrigger).
   */
  triggerConsent(): Observable<boolean> {
    const node = this.currentNode();
    if (!node) return of(false);
    const payload = {
      attemptId: this.authState().attemptId!,
      consentType: node.mode,
      leadId: this.ckycSharedStateService.leadId(),
      authFactor: node.subType,
      searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase(),
    } as ITriggerConsentRequest;
    return defer(() => {
      this.updateNode(node.id, { status: 'IN_PROGRESS', lastError: null });
      return this.ckycApi.triggerConsent(payload);
    }).pipe(
      map((response) => {
        if (payload.consentType === AuthenticationMode.OTP) {
          // OTP only: remember when the backend says it handled the send. Date.parse gives NaN for a bad/missing value,
          // so Number.isFinite keeps null in that case.
          const timestamp = Date.parse(response?.body?.timeStamp ?? '');
          this.otpState.update((s) => ({ ...s, lastAttemptedAt: Number.isFinite(timestamp) ? timestamp : null }));
        }
        if (!response?.success) {
          this.onTriggerFailure(node.id, ckycErrorMessage(response, CKYC_ERROR_MESSAGES.CONSENT_TRIGGER_FAILED(node.label)));
          return false;
        }
        this.onTriggerSuccess(node.id, response.messages);
        return true;
      }),
      catchError((error) => {
        if (payload.consentType === AuthenticationMode.OTP) {
          // Same as above for an HTTP error: the backend body sits under error.error for an HttpErrorResponse.
          const timestamp = Date.parse(error?.error?.body?.timeStamp ?? '');
          this.otpState.update((s) => ({ ...s, lastAttemptedAt: Number.isFinite(timestamp) ? timestamp : null }));
        }
        this.onTriggerFailure(node.id, ckycErrorMessage(error, CKYC_ERROR_MESSAGES.CONSENT_TRIGGER_FAILED(node.label)));
        return of(false);
      }),
      finalize(() => {
        // Unsubscribed before a response (Back, or the screen closed): the call never finished.
        if (this.findNode(node.id)?.status === 'IN_PROGRESS') this.updateNode(node.id, { status: 'PENDING' });
      }),
      takeUntil(this.cancelConsent$),
    );
  }

  /**
   * Sends the OTP again. Resends are the OTP's counted attempts (maxResends): only a resend the backend accepted
   * counts, and none is sent once they are used up. Wrong OTPs are not counted. Nothing is sent while a send is
   * still running (a double tap used to send two OTPs and count two resends).
   */
  resendOtp(): Observable<boolean> {
    const node = this.currentNode();
    if (!node || node.status === 'IN_PROGRESS' || !this.hasAttemptsLeft(node.resendCount, node.maxResends)) return of(false);
    // A resend is just another consent call for the same node; only a successful one increases resendCount.
    return this.triggerConsent().pipe(
      tap((sent) => {
        const current = this.findNode(node.id);
        if (sent && current) this.updateNode(node.id, { resendCount: current.resendCount + 1 });
      }),
    );
  }

  // User-started send of a node that waits for the user ("Trigger OTP" / "Re-trigger OTP").
  // Guard: only works while awaitingUserTrigger() is true (current node PENDING, or FAILED send with attempts left).
  triggerAwaitingNode(): Observable<boolean> {
    if (!this.awaitingUserTrigger()) return of(false);
    this.authState.update((s) => ({ ...s, error: null }));
    return this.sendCurrentNode();
  }

  /**
   * Validates the current node. A failure counts against the node's maxValidateAttempts (null = unlimited, as for
   * OTP, whose attempts are its resends); once used up, the queue moves on, except for a node picked in the method
   * picker, which stops there (the user goes Back). With unlimited attempts the error shows and the node stays, so
   * "Download Data" can be retried.
   */
  validate(otp?: string, otpIdentifier?: OtpIdentifier): Observable<boolean> {
    const node = this.currentNode();
    if (!node) return of(false);
    // Our message when the backend sends none; the OTP card shows it under the code field.
    const validateFallback =
      node.mode === AuthenticationMode.OTP
        ? CKYC_ERROR_MESSAGES.OTP_VERIFY_FAILED
        : CKYC_ERROR_MESSAGES.CONSENT_VALIDATE_FAILED;
    const request: IValidateConsentRequest = {
      attemptId: this.authState().attemptId!,
      consentType: node.mode,
      leadId: this.ckycSharedStateService.leadId(),
      // Only the OTP screen passes an OTP; FACEAUTH / MANUAL / CONSENT_AVAILABLE send empty consentData.
      consentData: otp ? { otp, otpIdentifier } : {},
      searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase()!,
    };
    // Loading starts when the call does (on subscribe), like triggerConsent.
    return defer(() => {
      this.authState.update((s) => ({ ...s, loading: true, error: null }));
      return this.ckycApi.validateConsent(request);
    }).pipe(
      map((response) => {
        if (!response?.success) {
          return this.onValidateFailure(node.id, ckycErrorMessage(response, validateFallback));
        }
        // Keep the queue and screens as they are: the flow is done. The host resets when it leaves the page.
        this.updateNode(node.id, { validateSuccess: true, lastError: null });
        // Submit CKYC sends the validated attempt.
        // Store the validated attemptId on the selected match: submitCkyc() in the flow service sends it later.
        this.flow.activeMatchSelection.update((selection) =>
          selection ? { ...selection, attemptId: response.body.attemptId } : selection,
        );
        // Hands the downloaded customer details to whoever listens on flow.validatedDetails$ (the DV flow screen).
        this.flow.emitValidatedDetails(response.body);
        return true;
      }),
      // HTTP error: same handling as a refused response; onValidateFailure returns false.
      catchError((error) => of(this.onValidateFailure(node.id, ckycErrorMessage(error, validateFallback)))),
      finalize(() => this.authState.update((s) => ({ ...s, loading: false }))),
      takeUntil(this.cancelConsent$),
    );
  }

  // A node that consent was sent for, still current, and not validated yet: "Download Data" may validate it.
  canValidate(node: ICkycAuthNodeConfig): boolean {
    return node.id === this.currentNode()?.id && node.status === 'SUCCESS' && node.validateSuccess !== true;
  }

  // Back from the auth screens: reset everything for this match and return to the enquiry list.
  cancelConsentFlow(): void {
    this.resetAuth();
    this.flow.returnToEnquiryReceived();
  }

  /**
   * Full reset: stop every running consent / validate call (including calls the queue started by itself),
   * clear the queue and the auth / OTP state. The service is app-wide, so the onboarding and DV flow screens
   * call this when they are destroyed; otherwise a late response could act on the next session.
   */
  resetAuth(): void {
    this.cancelConsent$.next();
    this.clearQueue();
    this._startFailedMatchKey.set(null);
    this.authState.set(INITIAL_AUTH_STATE);
    this.otpState.set(INITIAL_OTP_STATE);
  }

  // Authenticate did not start for this match card: the card shows the auth error (see startFailedMatchKey).
  // matchKey is '<enquiryId>_<matchIndex>', built by the match card (CkycEnquiryDetailsComponent); that card compares
  // it with startFailedMatchKey to show the error only on itself.
  markStartFailed(matchKey: string): void {
    this._startFailedMatchKey.set(matchKey);
  }

  // ---- Auth queue: building ----

  /**
   * Builds this match's queue from AUTH_CONFIG[phase], in the configured fallback order:
   * - a mode is used only if the backend returned it and it is enabled;
   * - a mode with factors gets one node per enabled factor (DOB -> RELATION -> BIRTHYEARPINCODE),
   *   and is skipped when every factor is off;
   * - a mode without factors (OTP) gets one node.
   * The flow starts on the first node, or, when that node is selectable, the method picker opens instead.
   */
  private buildLinearQueue(phase: SearchAttemptedPhase, applicableModes: readonly AuthenticationMode[]): void {
    const nodes: ICkycAuthNodeConfig[] = [];
    for (const config of AUTH_CONFIG[phase]) {
      if (!config.enabled || !applicableModes.includes(config.mode)) continue;
      if (!config.factors) {
        // nodes.length = the next index, stored as the node's "order" (its position in the queue).
        nodes.push(this.buildAuthNode(config, null, nodes.length));
        continue;
      }
      // Walk factors in the enum's order (DOB, RELATION, BIRTHYEARPINCODE) and add a node for each factor turned on.
      for (const factor of Object.values(AuthFactor)) {
        if (config.factors[factor]) {
          nodes.push(this.buildAuthNode(config, factor, nodes.length));
        }
      }
    }
    this._authNodes.set(nodes);
    // CONSENT_AVAILABLE is never selectable, so when the backend returns it the flow still starts on it.
    const openPicker = nodes[0]?.selectable === true;
    this._awaitingSelection.set(openPicker);
    this._currentNodeIndex.set(nodes.length > 0 && !openPicker ? 0 : null);
  }

  // Creates one fresh node (status PENDING, all counters 0) from its AUTH_CONFIG entry.
  // id: 'OTP' for a mode without factor, '<MODE>_<FACTOR>' (e.g. 'FACEAUTH_DOB') otherwise; ids are unique in a queue.
  // label: the text shown in the consent status table, e.g. "Face Auth DOB" (from AUTH_MODE_LABELS / AUTH_FACTOR_LABELS).
  // Optional config values get defaults here: requiresTrigger true, maxResends null, selectable false.
  private buildAuthNode(config: ModeConfiguration, subType: AuthFactor | null, order: number): ICkycAuthNodeConfig {
    return {
      id: subType ? `${config.mode}_${subType}` : config.mode,
      mode: config.mode,
      subType,
      label: subType ? `${AUTH_MODE_LABELS[config.mode]} ${AUTH_FACTOR_LABELS[subType]}` : AUTH_MODE_LABELS[config.mode],
      order,
      status: 'PENDING',
      requiresTrigger: config.requiresTrigger ?? true,
      autoTrigger: config.autoTrigger,
      triggerSuccess: null,
      validateSuccess: null,
      triggerAttemptCount: 0,
      maxTriggerAttempts: config.maxTriggerAttempts,
      validateAttemptCount: 0,
      maxValidateAttempts: config.maxValidateAttempts,
      resendCount: 0,
      maxResends: config.maxResends ?? null,
      lastError: null,
      selectable: config.selectable ?? false,
    };
  }

  // Empties the queue and closes the picker; used by resetAuth().
  private clearQueue(): void {
    this._authNodes.set([]);
    this._currentNodeIndex.set(null);
    this._awaitingSelection.set(false);
  }

  // ---- Auth queue: progress ----

  // Consent call accepted: node becomes SUCCESS (waiting for validate). For OTP it also starts the OTP timer
  // (expiresAt = now + TTL) and keeps the backend messages to show in the "OTP sent" banner.
  private onTriggerSuccess(nodeId: string, messages?: string[]): void {
    const node = this.updateNode(nodeId, { status: 'SUCCESS', triggerSuccess: true, lastError: null });
    // Success after an error (failed send, re-trigger, resend, fallback): the earlier error no longer applies.
    this.authState.update((s) => ({ ...s, error: null }));
    if (node?.mode === AuthenticationMode.OTP) {
      this.otpState.update((s) => ({
        ...s,
        generated: true,
        expiresAt: Date.now() + CKYC_OTP_TTL_SECONDS * 1000,
        successMessage: messages?.join(', ') || null,
      }));
    }
  }

  // Consent call failed. Order of decisions:
  // 1. mark the node FAILED and count the attempt;
  // 2. attempts left -> stay on this node and show the error (user can Re-trigger);
  // 3. no attempts left and picked from the picker -> stay, show the error (user goes Back);
  // 4. otherwise -> move to the next node in the queue (fallback).
  private onTriggerFailure(nodeId: string, message: string): void {
    const previous = this.findNode(nodeId);
    if (!previous) return;
    // The "!" is safe: the node was found just above, so updateNode returns it.
    const node = this.updateNode(nodeId, {
      status: 'FAILED',
      triggerSuccess: false,
      triggerAttemptCount: previous.triggerAttemptCount + 1,
      lastError: message,
    })!;
    // The last send failed: drop the "OTP sent" banner of an earlier send.
    if (node.mode === AuthenticationMode.OTP) this.otpState.update((s) => ({ ...s, successMessage: null }));
    if (this.hasAttemptsLeft(node.triggerAttemptCount, node.maxTriggerAttempts)) {
      // Stay on this node; the user sends it again (e.g. "Re-trigger OTP"). Backend message first (it used to be
      // replaced by "<label> failed. Please try again.").
      this.authState.update((s) => ({ ...s, error: message }));
      return;
    }
    if (node.selectable) {
      // Method picker: no fallback to another node. The user goes Back to the enquiries and picks again.
      this.authState.update((s) => ({ ...s, error: message }));
      return;
    }
    this.moveToNextNode(node);
  }

  // Returns false, so validate() can return it directly.
  // Validate failed: count the attempt and save the error. When the node's validate attempts are used up it becomes
  // FAILED and (unless it was picked in the picker) the queue falls back to the next node.
  private onValidateFailure(nodeId: string, message: string): false {
    const previous = this.findNode(nodeId);
    if (!previous) return false;
    const node = this.updateNode(nodeId, {
      validateSuccess: false,
      validateAttemptCount: previous.validateAttemptCount + 1,
      lastError: message,
    })!;
    // The OTP screen shows its own attempt count; FACEAUTH / PHYSICAL show the error message.
    if (node.mode !== AuthenticationMode.OTP) {
      this.authState.update((s) => ({ ...s, error: message }));
    }
    if (!this.hasAttemptsLeft(node.validateAttemptCount, node.maxValidateAttempts)) {
      this.updateNode(nodeId, { status: 'FAILED' });
      // Method picker: no fallback to another node. The user goes Back to the enquiries and picks again.
      if (!node.selectable) this.moveToNextNode(node);
    }
    return false;
  }

  /**
   * Moves past a used-up node. No node left -> manual verification. Otherwise the next node becomes current,
   * and is sent right away when it is autoTrigger (else it waits for the user).
   */
  private moveToNextNode(usedUp: ICkycAuthNodeConfig): void {
    // order is the index, so order + 1 is the next node in the queue (undefined after the last one).
    const next = this._authNodes()[usedUp.order + 1];
    if (!next) {
      this._currentNodeIndex.set(null);
      this.authState.update((s) => ({ ...s, error: CKYC_ERROR_MESSAGES.AUTH_METHODS_EXHAUSTED(usedUp.label) }));
      this.ckycSharedStateService.setManualVerificationEnabled(true);
      return;
    }
    this._currentNodeIndex.set(next.order);
    if (next.mode !== usedUp.mode) {
      // No "<mode> failed. Falling back to <mode>." of ours: the switch to the next mode shows no extra message.
      this.otpState.update((s) => ({ ...s, generated: false, expiresAt: null, lastAttemptedAt: null, successMessage: null }));
    }
    if (next.autoTrigger) {
      this.sendCurrentNode().subscribe();
    }
  }

  // Shared attempt check for triggers, validates and resends. max null means "no limit".
  private hasAttemptsLeft(used: number, max: number | null): boolean {
    return max === null || used < max;
  }

  // Reads the latest copy of a node; always use this after an await/response, never a node captured earlier.
  private findNode(nodeId: string): ICkycAuthNodeConfig | undefined {
    return this._authNodes().find((node) => node.id === nodeId);
  }

  // Returns the updated node (undefined if the queue was cleared meanwhile).
  // Immutable update: copies the array and the changed node, so the signal sees a new value and the screens refresh.
  private updateNode(nodeId: string, patch: Partial<ICkycAuthNodeConfig>): ICkycAuthNodeConfig | undefined {
    this._authNodes.update((nodes) => nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)));
    return this.findNode(nodeId);
  }
}
