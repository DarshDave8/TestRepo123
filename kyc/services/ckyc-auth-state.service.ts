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
import { backendErrorMessage, ckycErrorMessage } from '../utils/ckyc-error.util';
import { SnackbarService } from 'src/app/shared/service/snackbar.service';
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

const INITIAL_AUTH_STATE: AuthDomainState = { loading: false, attemptId: null };

const INITIAL_OTP_STATE: OtpDomainState = {
  generated: false,
  expiresAt: null,
  lastAttemptedAt: null,
  hasMobileNumber: false,
  hasEmailAddress: false,
  successMessage: null,
};

@Injectable({ providedIn: 'root' })
export class CkycAuthStateService {
  private readonly ckycSharedStateService = inject(CkycSharedStateService);
  private readonly ckycApi = inject(CkycOnboardingService);
  private readonly flow = inject(CkycFlowStateService);
  private readonly snackbar = inject(SnackbarService);
  private readonly cancelConsent$ = new Subject<void>();

  readonly authState = signal<AuthDomainState>(INITIAL_AUTH_STATE);
  readonly otpState = signal<OtpDomainState>(INITIAL_OTP_STATE);
  private readonly _authNodes = signal<readonly ICkycAuthNodeConfig[]>([]);
  readonly authNodes = this._authNodes.asReadonly();
  private readonly _currentNodeIndex = signal<number | null>(null);
  private readonly _awaitingSelection = signal(false);
  readonly awaitingSelection = this._awaitingSelection.asReadonly();

  /** The nodes shown as options in the method picker. */
  readonly selectableNodes = computed(() => this._authNodes().filter((node) => node.selectable === true));

  /**
   * The node we are working on now (null when there is none).
   *
   * Code notes: `?? null` covers an index that points past the end of the list (e.g. right after the queue was
   * cleared), so the result is always a node or null, never undefined.
   */
  readonly currentNode = computed<ICkycAuthNodeConfig | null>(() => {
    const index = this._currentNodeIndex();
    return index === null ? null : (this._authNodes()[index] ?? null);
  });

  /**
   * true = the current node waits for the user to press "Trigger OTP" / "Re-trigger OTP".
   * That is: not sent yet (PENDING), or its send failed and it still has send tries left.
   * A node whose validate failed is not offered again here; the user goes Back and picks again.
   */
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

  /**
   * Modes we have got to so far, in queue order. Each one shows its screen; earlier screens stay on the page.
   * "Reached" = already sent (not PENDING) or the current node. Set removes repeats, since one mode can have
   * several nodes (FACEAUTH_DOB, FACEAUTH_RELATION, ...).
   *
   * Code notes: `[...new Set(list)]` keeps the first copy of each mode and keeps the order, then turns the Set
   * back into an array.
   */
  readonly reachedModes = computed<readonly AuthenticationMode[]>(() => {
    const current = this._currentNodeIndex();
    const reached = this._authNodes().filter((node) => node.status !== 'PENDING' || node.order === current);
    return [...new Set(reached.map((node) => node.mode))];
  });

  /**
   * The newest reached mode is the active screen (the only one with a Back button).
   *
   * Code notes: `.at(-1)` reads the last item of the array (undefined when it is empty, so `?? null`).
   */
  readonly activeScreenMode = computed<AuthenticationMode | null>(() => this.reachedModes().at(-1) ?? null);

  /**
   * true while any call is running; screens disable their buttons.
   *
   * Code notes: two sources are checked because they cover different calls. authState.loading is set by the
   * modes call and by validate; a node in IN_PROGRESS covers trigger calls and the CONSENT_AVAILABLE validate.
   */
  readonly isBusy = computed(
    () => this.authState().loading || this._authNodes().some((node) => node.status === 'IN_PROGRESS'),
  );

  /**
   * Step 1. Asks the backend which modes this match allows, then builds the queue.
   *
   * - Clears anything left from a previous match first.
   * - Success: saves the customer's OTP channels (mobile / email) and the attemptId, and builds the queue from
   *   applicableConsentTypes (only modes also enabled in AUTH_CONFIG become nodes).
   * - Failure: shows the error and switches on manual verification (no auth is possible).
   *
   * Code notes (the RxJS pipe, top to bottom):
   * - tap: does the work with the response (state updates) without changing it.
   * - map: turns the response into true / false for the caller.
   * - catchError: an HTTP error shows the error and becomes false, so the caller never gets an error.
   * - finalize: always runs at the end (success, error or cancel) and switches the spinner off.
   * - takeUntil(cancelConsent$): resetAuth() stops the call; the reply is then ignored.
   * @returns true when the modes loaded, false otherwise.
   */
  loadApplicableModes(
    enquiryId: string,
    enquiryResponseId: string,
    leadId: string | null,
    phase: SearchAttemptedPhase,
  ): Observable<boolean> {
    this.resetAuth();
    this.authState.update((s) => ({ ...s, loading: true }));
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
            this.snackbar.error(ckycErrorMessage(res, CKYC_ERROR_MESSAGES.AUTH_MODES_LOAD_FAILED));
            this.ckycSharedStateService.setManualVerificationEnabled(true);
            return;
          }
          this.showInfo(res);
          this.otpState.update((s) => ({
            ...s,
            hasMobileNumber: res.body?.hasMobileNumber,
            hasEmailAddress: res.body?.hasEmailAddress,
          }));
          this.buildLinearQueue(phase, res.body?.applicableConsentTypes || []);
          this.authState.update((s) => ({ ...s, attemptId: res.body.attemptId }));
        }),
        map((res) => Boolean(res?.success)),
        catchError((err) => {
          this.snackbar.error(ckycErrorMessage(err, CKYC_ERROR_MESSAGES.AUTH_MODES_LOAD_FAILED));
          return of(false);
        }),
        finalize(() => this.authState.update((s) => ({ ...s, loading: false }))),
        takeUntil(this.cancelConsent$),
      );
  }

  /**
   * Step 2. Starts the queue built by loadApplicableModes().
   *
   * - Picker open: nothing to send yet.
   * - First node is autoTrigger (e.g. CONSENT_AVAILABLE, Profile Creation OTP): sends it now.
   * - Otherwise: waits for the user's button.
   * @returns false when there is no node at all (manual verification is switched on), true otherwise.
   */
  startQueue(): boolean {
    if (this._awaitingSelection()) return true;
    const first = this.currentNode();
    if (!first) {
      this.snackbar.error(CKYC_ERROR_MESSAGES.NO_AUTH_METHODS);
      this.ckycSharedStateService.setManualVerificationEnabled(true);
      return false;
    }
    if (first.autoTrigger) {
      this.sendCurrentNode().subscribe();
    }
    return true;
  }

  /**
   * The user picked a mode + factor in the method picker: closes the picker, makes that node current
   * (node.order = its position in the queue) and sends it.
   *
   * The call is owned by this service (resetAuth cancels it), so it keeps running after the picker closes.
   * @returns false if the picker is not open or the node is not a picker option.
   */
  triggerPickedNode(nodeId: string): boolean {
    const node = this.findNode(nodeId);
    if (!this._awaitingSelection() || node?.selectable !== true) return false;
    this._awaitingSelection.set(false);
    this._currentNodeIndex.set(node.order);
    this.sendCurrentNode().subscribe();
    return true;
  }

  /**
   * Makes the current node's first call.
   *
   * - Usually that is trigger.
   * - CONSENT_AVAILABLE has no trigger (consent exists), so it goes straight to validate. defer() means nothing
   *   happens until someone subscribes. The node is marked IN_PROGRESS so isBusy stays true for the whole call
   *   (authState.loading alone can be cleared early). When the call ends the node is marked SUCCESS, so a failed
   *   download can be retried with "Download Data".
   *
   * Code notes: `if (status === 'IN_PROGRESS')` in finalize only changes a node that is still busy. If validate
   * already moved the node on (e.g. to FAILED and the next node), finalize leaves it alone.
   */
  private sendCurrentNode(): Observable<boolean> {
    const node = this.currentNode();
    if (!node) return of(false);
    if (node.requiresTrigger) return this.triggerConsent();
    return defer(() => {
      this.updateNode(node.id, { status: 'IN_PROGRESS', lastError: null });
      return this.validate();
    }).pipe(
      finalize(() => {
        if (this.findNode(node.id)?.status === 'IN_PROGRESS') this.updateNode(node.id, { status: 'SUCCESS' });
      }),
    );
  }

  /**
   * Trigger: sends the consent request for the current node (for OTP, this sends the OTP).
   *
   * - Success: node waits for validate (OTP entry / "Download Data"). See onTriggerSuccess.
   * - Failure (refused or HTTP error): retry, stop, or move to the next node. See onTriggerFailure.
   * - OTP only: saves the backend timeStamp as "Last OTP attempt" (null if missing or invalid). On an HTTP
   *   error the backend body is under error.error.
   * - Cancelled before a reply (Back / screen closed): the node goes back to PENDING (not sent).
   *
   * Code notes:
   * - `attemptId!` tells TypeScript the value is not null. It is set by loadApplicableModes before any trigger.
   * - `as ITriggerConsentRequest` forces the payload type: leadId and searchAttemptedPhase can be null in the
   *   shared state, while the request type does not allow null.
   * - defer(): the node is marked IN_PROGRESS only when the call really starts (on subscribe), not when this
   *   method is called.
   * - `Date.parse(x ?? '')` gives NaN for a missing or bad date; `Number.isFinite` turns NaN into null.
   * - map handles a reply with success false; catchError handles an HTTP error. Both go to onTriggerFailure.
   * @returns true when the backend accepted the request.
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
          const timestamp = Date.parse(response?.body?.timeStamp ?? '');
          this.otpState.update((s) => ({ ...s, lastAttemptedAt: Number.isFinite(timestamp) ? timestamp : null }));
        }
        if (!response?.success) {
          this.onTriggerFailure(node.id, ckycErrorMessage(response, CKYC_ERROR_MESSAGES.CONSENT_TRIGGER_FAILED(node.label)));
          return false;
        }
        this.showInfo(response);
        this.onTriggerSuccess(node.id, response.messages);
        return true;
      }),
      catchError((error) => {
        if (payload.consentType === AuthenticationMode.OTP) {
          const timestamp = Date.parse(error?.error?.body?.timeStamp ?? '');
          this.otpState.update((s) => ({ ...s, lastAttemptedAt: Number.isFinite(timestamp) ? timestamp : null }));
        }
        this.onTriggerFailure(node.id, ckycErrorMessage(error, CKYC_ERROR_MESSAGES.CONSENT_TRIGGER_FAILED(node.label)));
        return of(false);
      }),
      finalize(() => {
        if (this.findNode(node.id)?.status === 'IN_PROGRESS') this.updateNode(node.id, { status: 'PENDING' });
      }),
      takeUntil(this.cancelConsent$),
    );
  }

  /**
   * "Resend OTP": triggers the OTP node again.
   *
   * - Limited by maxResends; only resends the backend accepted are counted. Wrong OTP entries are not counted.
   * - Ignored while a send is running (stops a double tap sending two OTPs).
   *
   * Code notes: after the reply the node is read again with findNode(). The `node` captured at the start is an
   * old copy; its resendCount may be out of date.
   * @returns true when the resend was accepted.
   */
  resendOtp(): Observable<boolean> {
    const node = this.currentNode();
    if (!node || node.status === 'IN_PROGRESS' || !this.hasAttemptsLeft(node.resendCount, node.maxResends)) return of(false);
    return this.triggerConsent().pipe(
      tap((sent) => {
        const current = this.findNode(node.id);
        if (sent && current) this.updateNode(node.id, { resendCount: current.resendCount + 1 });
      }),
    );
  }

  /**
   * "Trigger OTP" / "Re-trigger OTP" button. Does nothing unless awaitingUserTrigger() is true.
   */
  triggerAwaitingNode(): Observable<boolean> {
    if (!this.awaitingUserTrigger()) return of(false);
    return this.sendCurrentNode();
  }

  /**
   * Validate: checks consent and downloads the customer's CKYC data.
   *
   * - Only OTP sends data (the code + which channel it went to); other modes send {}.
   * - If the backend sends no error text, our own message is used (OTP or consent wording).
   * - Success: the auth step is done. Queue and screens stay as they are (the host page resets when it closes).
   *   The validated attemptId is saved on the selected match (Submit CKYC sends it later, see flow service
   *   submitCkyc()), and the downloaded customer details go to flow.validatedDetails$ (the DV flow screen).
   * - Failure (refused or HTTP error): uses one validate try (maxValidateAttempts; null = no limit, e.g. OTP,
   *   where wrong codes are free). See onValidateFailure.
   *
   * Code notes:
   * - `attemptId!` / `searchAttemptedPhase()!` tell TypeScript these are not null; both are set before validate.
   * - defer(): the spinner (authState.loading) starts only when the call really starts (on subscribe).
   * - catchError wraps the result in of(...) because catchError must return an Observable.
   * - `selection ? {...} : selection` updates the selected match only if there is one (null stays null).
   * @param otp the code the user typed (OTP only).
   * @param otpIdentifier the channel the OTP went to (OTP only).
   * @returns true when validated.
   */
  validate(otp?: string, otpIdentifier?: OtpIdentifier): Observable<boolean> {
    const node = this.currentNode();
    if (!node) return of(false);
    const validateFallback =
      node.mode === AuthenticationMode.OTP
        ? CKYC_ERROR_MESSAGES.OTP_VERIFY_FAILED
        : CKYC_ERROR_MESSAGES.CONSENT_VALIDATE_FAILED;
    const request: IValidateConsentRequest = {
      attemptId: this.authState().attemptId!,
      consentType: node.mode,
      leadId: this.ckycSharedStateService.leadId(),
      consentData: otp ? { otp, otpIdentifier } : {},
      searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase()!,
    };
    return defer(() => {
      this.authState.update((s) => ({ ...s, loading: true }));
      return this.ckycApi.validateConsent(request);
    }).pipe(
      map((response) => {
        if (!response?.success) {
          return this.onValidateFailure(node.id, ckycErrorMessage(response, validateFallback));
        }
        this.showInfo(response);
        this.updateNode(node.id, { validateSuccess: true, lastError: null });
        this.flow.activeMatchSelection.update((selection) =>
          selection ? { ...selection, attemptId: response.body.attemptId } : selection,
        );
        this.flow.emitValidatedDetails(response.body);
        return true;
      }),
      catchError((error) => of(this.onValidateFailure(node.id, ckycErrorMessage(error, validateFallback)))),
      finalize(() => this.authState.update((s) => ({ ...s, loading: false }))),
      takeUntil(this.cancelConsent$),
    );
  }

  /**
   * Can "Download Data" be pressed for this node? Yes if it is current, sent successfully and not validated yet.
   */
  canValidate(node: ICkycAuthNodeConfig): boolean {
    return node.id === this.currentNode()?.id && node.status === 'SUCCESS' && node.validateSuccess !== true;
  }

  /**
   * Back button on the auth screens: clears everything and returns to the enquiry (search results) list.
   */
  cancelConsentFlow(): void {
    this.resetAuth();
    this.flow.returnToEnquiryReceived();
  }

  /**
   * Full reset: cancels running calls, empties the queue, clears auth + OTP state.
   *
   * - cancelConsent$ stops every call this service started, including follow-up calls the queue makes on its own.
   *   A root service is never destroyed, so takeUntilDestroyed would never fire; this Subject is the teardown.
   * - Screens call this when they close; otherwise a late reply could change the next customer's state.
   */
  resetAuth(): void {
    this.cancelConsent$.next();
    this.clearQueue();
    this.authState.set(INITIAL_AUTH_STATE);
    this.otpState.set(INITIAL_OTP_STATE);
  }

  /**
   * Builds the auth queue: turns AUTH_CONFIG[phase] into nodes, keeping its order (that order is the fallback order).
   *
   * Terms:
   * - Mode = how the customer gives consent: OTP (code sent to mobile / email), FACEAUTH (face match),
   *   MANUAL (physical, in-person; backend 'PHYSICAL'), CONSENT_AVAILABLE (consent already given; backend 'AUTO').
   * - Factor = the detail FACEAUTH / MANUAL are checked against: DOB (date of birth), RELATION (relation details),
   *   BIRTHYEARPINCODE (year of birth + pincode). OTP has no factor.
   * - Node = one mode + factor pair = one attempt we can make (e.g. FACEAUTH_DOB, OTP). It also records what
   *   happened to that attempt: status, tries used, last error.
   * - Phase = PROFILE_CREATION (OTP, sent automatically) or DIGITAL_VERIFICATION (user picks in the method picker).
   *
   * Rules:
   * - Skip a mode that is disabled or that the backend did not allow.
   * - Mode without factors (OTP) -> one node.
   * - Mode with factors (FACEAUTH, MANUAL) -> one node per enabled factor, in order DOB, RELATION, BIRTHYEARPINCODE.
   * - nodes.length is the new node's position in the queue (its "order"), because the node is pushed at that
   *   index.
   * - `Object.values(AuthFactor)` lists the factors in the order the enum declares them; that sets the node order.
   * Example (Digital Verification): CONSENT_AVAILABLE, MANUAL_DOB, MANUAL_RELATION, ..., FACEAUTH_DOB, ..., OTP.
   *
   * If the first node is a picker option, the picker opens; otherwise the first node becomes current.
   * CONSENT_AVAILABLE is never a picker option, so when the backend allows it, it runs first and the picker waits.
   */
  private buildLinearQueue(phase: SearchAttemptedPhase, applicableModes: readonly AuthenticationMode[]): void {
    const nodes: ICkycAuthNodeConfig[] = [];
    for (const config of AUTH_CONFIG[phase]) {
      if (!config.enabled || !applicableModes.includes(config.mode)) continue;
      if (!config.factors) {
        nodes.push(this.buildAuthNode(config, null, nodes.length));
        continue;
      }
      for (const factor of Object.values(AuthFactor)) {
        if (config.factors[factor]) {
          nodes.push(this.buildAuthNode(config, factor, nodes.length));
        }
      }
    }
    this._authNodes.set(nodes);
    const openPicker = nodes[0]?.selectable === true;
    this._awaitingSelection.set(openPicker);
    this._currentNodeIndex.set(nodes.length > 0 && !openPicker ? 0 : null);
  }

  /**
   * Makes one fresh node (PENDING, all counters 0) from its AUTH_CONFIG entry.
   *
   * - id: 'OTP', or '<MODE>_<FACTOR>' like 'FACEAUTH_DOB'.
   * - label: text for the consent status table, like "Face auth with DOB".
   *
   * Code notes: `config.x ?? default` fills in the optional AUTH_CONFIG values: requiresTrigger true, maxResends
   * null (no limit), selectable false.
   */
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

  /**
   * Empties the queue and closes the picker.
   */
  private clearQueue(): void {
    this._authNodes.set([]);
    this._currentNodeIndex.set(null);
    this._awaitingSelection.set(false);
  }

  /**
   * Trigger worked: node is SUCCESS (now waiting for validate).
   *
   * For OTP: starts the Resend timer and keeps the backend text for the "OTP sent" banner.
   *
   * Code notes: expiresAt is a time in milliseconds (Date.now() + seconds * 1000). `messages?.join(', ') || null`
   * joins the backend messages, or stores null when there are none.
   */
  private onTriggerSuccess(nodeId: string, messages?: string[]): void {
    const node = this.updateNode(nodeId, { status: 'SUCCESS', triggerSuccess: true, lastError: null });
    if (node?.mode === AuthenticationMode.OTP) {
      this.otpState.update((s) => ({
        ...s,
        generated: true,
        expiresAt: Date.now() + CKYC_OTP_TTL_SECONDS * 1000,
        successMessage: messages?.join(', ') || null,
      }));
    }
  }

  /**
   * Trigger failed: marks the node FAILED, uses one try and hides the old "OTP sent" banner. Then:
   *
   * - tries left             -> stay; show the error; the user can Re-trigger.
   * - none left, picked node -> stay; show the error; the user goes Back.
   * - none left, queue node  -> move to the next node.
   *
   * Code notes: the "!" after updateNode is safe because the node was found just before. The new attempt count is
   * built from `previous`, the copy read just before the update.
   */
  private onTriggerFailure(nodeId: string, message: string): void {
    const previous = this.findNode(nodeId);
    if (!previous) return;
    const node = this.updateNode(nodeId, {
      status: 'FAILED',
      triggerSuccess: false,
      triggerAttemptCount: previous.triggerAttemptCount + 1,
      lastError: message,
    })!;
    if (node.mode === AuthenticationMode.OTP) this.otpState.update((s) => ({ ...s, successMessage: null }));
    if (this.hasAttemptsLeft(node.triggerAttemptCount, node.maxTriggerAttempts)) {
      this.snackbar.error(message);
      return;
    }
    if (node.selectable) {
      this.snackbar.error(message);
      return;
    }
    this.moveToNextNode(node, message);
  }

  /**
   * Validate failed: uses one validate try and saves the error. Then:
   *
   * - tries left (or no limit) -> stay; show the error (e.g. wrong OTP, retry "Download Data").
   * - none left, picked node   -> node FAILED; show the error; the user goes Back.
   * - none left, queue node    -> node FAILED; move to the next node (which shows the error).
   *
   * Code notes: the return type is the literal `false`, so TypeScript knows it can never return true.
   * @returns always false, so validate() can return it directly.
   */
  private onValidateFailure(nodeId: string, message: string): false {
    const previous = this.findNode(nodeId);
    if (!previous) return false;
    const node = this.updateNode(nodeId, {
      validateSuccess: false,
      validateAttemptCount: previous.validateAttemptCount + 1,
      lastError: message,
    })!;
    if (!this.hasAttemptsLeft(node.validateAttemptCount, node.maxValidateAttempts)) {
      this.updateNode(nodeId, { status: 'FAILED' });
      if (!node.selectable) {
        this.moveToNextNode(node, message);
        return false;
      }
    }
    this.snackbar.error(message);
    return false;
  }

  /**
   * Fallback: leaves a node that has no tries left. The next node is order + 1 (undefined after the last one).
   *
   * - No next node -> one snackbar with the reason + "no other method", and manual verification is switched on.
   * - Next node    -> it becomes current; if it is a different mode the old OTP card state is cleared; it is sent
   *                   now if autoTrigger, else it waits for the user.
   * @param usedUp the node that has no tries left.
   * @param reason why it failed (shown in the snackbar).
   */
  private moveToNextNode(usedUp: ICkycAuthNodeConfig, reason: string): void {
    const next = this._authNodes()[usedUp.order + 1];
    if (!next) {
      this._currentNodeIndex.set(null);
      this.snackbar.error(`${reason} ${CKYC_ERROR_MESSAGES.AUTH_METHODS_EXHAUSTED(usedUp.label)}`);
      this.ckycSharedStateService.setManualVerificationEnabled(true);
      return;
    }
    this.snackbar.error(reason);
    this._currentNodeIndex.set(next.order);
    if (next.mode !== usedUp.mode) {
      this.otpState.update((s) => ({ ...s, generated: false, expiresAt: null, lastAttemptedAt: null, successMessage: null }));
    }
    if (next.autoTrigger) {
      this.sendCurrentNode().subscribe();
    }
  }

  /**
   * Shows the backend's message from a successful call, if there is one.
   */
  private showInfo(response: unknown): void {
    const message = backendErrorMessage(response);
    if (message) this.snackbar.info(message);
  }

  /**
   * Are tries left? max null = no limit. Used for trigger, validate and resend counts.
   */
  private hasAttemptsLeft(used: number, max: number | null): boolean {
    return max === null || used < max;
  }

  /**
   * Latest copy of a node. After a reply, always look the node up again; an older copy may be stale.
   */
  private findNode(nodeId: string): ICkycAuthNodeConfig | undefined {
    return this._authNodes().find((node) => node.id === nodeId);
  }

  /**
   * Changes some fields of one node. Builds a new array so the signal notices the change and the screens refresh.
   *
   * Code notes: `{ ...node, ...patch }` copies the node and overwrites only the fields in patch. Changing the old
   * object directly would not update the screens, because the signal would still hold the same array.
   * @returns the new copy of the node (undefined if the queue was cleared meanwhile).
   */
  private updateNode(nodeId: string, patch: Partial<ICkycAuthNodeConfig>): ICkycAuthNodeConfig | undefined {
    this._authNodes.update((nodes) => nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)));
    return this.findNode(nodeId);
  }
}
