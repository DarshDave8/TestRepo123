// Screenshot transcription: images 3 and 4 (2026-10-29), plus the DV submit logic of commit 9689250e.
// SOURCE GAP: not every original line is visible. Do not treat this as build-ready.
// SOURCE GAP: the real file also has triggerEnquiries() and triggerEnquiriesResponse (seen only in part in
// 9689250e); they are not transcribed here.
import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject, catchError, finalize, map, of, switchMap, takeUntil, type Observable } from 'rxjs';
import { CkycOnboardingService } from './ckyc-onboarding.service';
import {
  CKYC_ERROR_MESSAGES,
  CkycSearchAction,
  CkycSearchOption,
  SearchAttemptedPhase, // used by the DV auto-submit in loadEnquiries()
} from '../constants/ckyc-onboarding.constants';
import { ckycErrorMessage } from '../utils/ckyc-error.util';
import { CkycStepManager } from '../ckyc-step-manager';
import {
  CkycEnquiryGroups,
  CkycFieldValues,
  CkycFlowStep,
  CkycRelatedPersonName,
  CkycSavedOvd,
  IActiveMatchSelection,
} from '../models/ckyc-onboarding.model';
import { ICkycEnquiryListResponseBody, ICkycSearchResponse } from '../models/ckyc-search-response.model';
import { CkycEnquiriesRequest, CkycSearchRequest } from '../models/ckyc-search-request.model';
import { ICustomerBasicDetails } from '../../model/customer-basic-details.model';
import { CkycSharedStateService } from './ckyc-shared-state.service';
import { ISubmitCkycRequest, IUpdateEnquiry, IUpdateEnquiryRequest } from '../models/ckyc-consent-request.model';

// Type trick: "the type of the first parameter of CkycOnboardingService.enquireCkyc". Keeps enquire() in step with
// the API service without importing its request type by name.
type ServiceSearchRequest = Parameters<CkycOnboardingService['enquireCkyc']>[0];

// App-wide since 9689250e removed the onboarding component's providers (the DV flow screen injects it too).
// INFERRED: the real decorator was not photographed.
@Injectable({ providedIn: 'root' })
// CkycFlowStateService: owns the CKYC journey before and after authentication.
// - search step: enquire() runs a CKYC search;
// - enquiry list step: loadEnquiries() loads past searches and their matching records; setActiveMatch() remembers
//   the record the user chose to authenticate;
// - submit: ckycDvSubmit() / submitCkyc() send the final CKYC decision.
// Authentication itself lives in CkycAuthStateService, which calls back into this service (activeMatchSelection,
// emitValidatedDetails, returnToEnquiryReceived).
export class CkycFlowStateService {
  private readonly ckycApi = inject(CkycOnboardingService);
  private readonly stepManager = new CkycStepManager();
  private readonly ckycSharedStateService = inject(CkycSharedStateService);

  // navigation
  // Which screen of the flow is shown ('search', 'enquiryReceived', ...). Change it only through goToStep().
  readonly step = this.stepManager.step;
  readonly selectedSearchOption = signal<CkycSearchOption | null>(CkycSearchOption.CKYC);

  // base signals
  readonly enquiries = signal<readonly ICkycEnquiryListResponseBody[]>([]);
  readonly activeMatchSelection = signal<IActiveMatchSelection | null>(null);
  readonly isTriggerEnquiriesSuccess = signal<boolean>(false); // set by triggerEnquiries() (not transcribed)

  // status signal
  readonly isEditable = signal<boolean>(false);
  readonly historyLoading = signal<boolean>(false);
  readonly historyError = signal<string | null>(null);
  readonly enquiryLoading = signal<boolean>(false);
  readonly enquiryError = signal<string | null>(null);
  // Update-enquiry / submit errors, shown above Submit CKYC (they used to go to enquiryError, the search alert).
  readonly submitError = signal<string | null>(null);

  // Event stream (not state): emits once per successful validate with the customer details from CKYC.
  private readonly validatedDetailsSubject = new Subject<ICustomerBasicDetails>();
  readonly validatedDetails$: Observable<ICustomerBasicDetails> = this.validatedDetailsSubject.asObservable();

  // Search form values kept here so the form can be refilled when the user comes back to the search step.
  readonly savedOvds = signal<readonly CkycSavedOvd[]>([]);
  readonly searchValues = signal<CkycFieldValues>({});
  readonly relatedPersonValues = signal<CkycRelatedPersonName>({});
  readonly searchFileNames = signal<Readonly<Record<string, string>>>({});

  // Event stream for search form actions (e.g. clear/reset); the search form listens on clearForm$.
  private clearFormSubject = new Subject<CkycSearchAction>();
  clearForm$ = this.clearFormSubject.asObservable();

  // Fired by reset(): drops responses still on the way, so they cannot fill the next lead's screen.
  // (takeUntilDestroyed would never fire here: an app-wide service is never destroyed.)
  private readonly reset$ = new Subject<void>();
  readonly isDefaultSubmitTriggerSuccessful = signal<boolean>(false);
  // Only enquiries that found at least one record, newest first.
  readonly displayedEnquiries = computed(() =>
    [...(this.enquiries() ?? [])]
      .filter((enquiry) => (enquiry.results?.length ?? 0) > 0)
      .sort((a, b) => {
        const timestampA = this.getTimestamp(a);
        const timestampB = this.getTimestamp(b);
        // Enquiries without a valid timestamp go to the bottom
        if (timestampA === null && timestampB === null) return 0;
        if (timestampA === null) return 1;
        if (timestampB === null) return -1;
        // Newest first
        return timestampB - timestampA;
      }),
  );

  // An OVD search that found at least one record.
  readonly isAtleastOneOVDRecordPresent = computed<boolean>(() =>
    this.enquiries().some(
      (eachEnquiry) =>
        eachEnquiry.enquiryRequest.searchOption === CkycSearchOption.OVD && (eachEnquiry.results?.length ?? 0) > 0,
    ),
  );
  // displayedEnquiries grouped by search option (e.g. CKYC, OVD), so the list can show one section per option.
  // Each item is wrapped as { transaction: enquiry } because the list template expects that shape.
  readonly enquiryGroups = computed<CkycEnquiryGroups>(() => {
    const grouped: CkycEnquiryGroups = {};
    for (const enquiry of this.displayedEnquiries()) {
      const searchOption = enquiry.enquiryRequest?.searchOption ?? '';
      if (!grouped[searchOption]) {
        grouped[searchOption] = [];
      }
      grouped[searchOption].push({
        transaction: enquiry,
      });
    }
    return grouped;
  });

  // Submit action for the CKYC flow in DV.
  // If the user confirmed that none of the enquiries pertains to the customer, mark them so with update-enquiry
  // first, then submit; otherwise (or when there is nothing to mark) submit directly.
  ckycDvSubmit(): Observable<boolean> {
    this.submitError.set(null);
    if (!this.ckycSharedStateService.isCkycConsentChecked() || this.enquiries().length === 0) {
      return this.submitCkyc();
    }
    const updateEnquiryArray: IUpdateEnquiry[] = [];
    this.enquiries().forEach((eachResult) => {
      (eachResult.results ?? []).forEach((eachEnquiry) => {
        if (eachEnquiry) {
          updateEnquiryArray.push({
            enquiryId: eachEnquiry.enquiryId!,
            enquiryResponseId: eachEnquiry.enquiryResponseId!,
            // We only get here when the "none of these records belong to the customer" box is checked, so this is false for
            // every record: the backend marks all of them as not this customer.
            isEnquiryBelongsCustomer: !this.ckycSharedStateService.isCkycConsentChecked(),
          });
        }
      });
    });
    const updateEnquiryRequest: IUpdateEnquiryRequest = {
      enquiries: updateEnquiryArray,
      searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase()!,
      leadId: this.ckycSharedStateService.leadDetails()?.leadId!,
    };
    return this.ckycApi.updateEnquiries(updateEnquiryRequest).pipe(
      // Submit only after the update succeeded; a refused update used to fail silently.
      switchMap((res) => {
        if (res?.success) return this.submitCkyc();
        this.submitError.set(ckycErrorMessage(res, CKYC_ERROR_MESSAGES.UPDATE_ENQUIRY_FAILED));
        return of(false);
      }),
      catchError((error) => {
        this.submitError.set(ckycErrorMessage(error, CKYC_ERROR_MESSAGES.UPDATE_ENQUIRY_FAILED));
        return of(false);
      }),
      takeUntil(this.reset$),
    );
  }

  // Final CKYC submit. With a selected match it sends that match's ids (and the validated attemptId); without one it
  // sends the first OVD search's enquiryId. Errors go to submitError; returns true only when the backend accepts.
  submitCkyc(): Observable<boolean> {
    this.submitError.set(null);
    const submitRequest: ISubmitCkycRequest = {
      enquiryId: '',
      enquiryResponseId: null,
      attemptId: null,
      leadId: this.ckycSharedStateService.leadDetails()?.leadId!, // both paths (9689250e set it only for a match)
    };
    if (this.activeMatchSelection()) {
      submitRequest.enquiryId = this.activeMatchSelection()?.enquiryId!;
      submitRequest.enquiryResponseId = this.activeMatchSelection()?.enquiryResponseId!;
      submitRequest.attemptId = this.activeMatchSelection()?.attemptId!;
    } else {
      // No active match selection (non-OVD): take the enquiry id of the first OVD search.
      const ovdEnquiry = this.enquiries().find(
        (enquiry) => enquiry.enquiryRequest.searchOption === CkycSearchOption.OVD,
      );
      if (ovdEnquiry) submitRequest.enquiryId = ovdEnquiry.enquiryId;
    }
    return this.ckycApi.submit(submitRequest).pipe(
      map((res) => {
        // Two levels of success: the HTTP response (res.success) and the submit result inside its body (res.body.success).
        if (res?.success && res.body?.success) return true;
        // Refused (top level or body): show why. A top-level refusal used to fail silently.
        this.submitError.set(ckycErrorMessage(res, CKYC_ERROR_MESSAGES.SUBMIT_FAILED));
        return false;
      }),
      catchError((error) => {
        this.submitError.set(ckycErrorMessage(error, CKYC_ERROR_MESSAGES.SUBMIT_FAILED));
        return of(false);
      }),
      takeUntil(this.reset$),
    );
  }

  // Loads every CKYC search done for this lead (the enquiry list) into enquiries().
  // Side effect in DV: when no search found any record there is nothing to authenticate, so it submits CKYC at once
  // and sets isDefaultSubmitTriggerSuccessful, which the DV screen uses to finish the step.
  // Subscribes itself (fire and forget); takeUntil(reset$) drops the response if the flow is reset meanwhile.
  loadEnquiries(): void {
    this.historyLoading.set(true);
    this.historyError.set(null);
    const request: CkycEnquiriesRequest = {
      searchAttemptedPhase: this.ckycSharedStateService.searchAttemptedPhase()!,
      leadId: this.ckycSharedStateService.leadId() ?? '',
    };
    // Clear the old list first, so the screen never shows stale enquiries while the new ones load.
    this.enquiries.set([]);
    this.ckycApi
      .getEnquiries(request)
      .pipe(
        finalize(() => this.historyLoading.set(false)),
        takeUntil(this.reset$),
      )
      .subscribe({
        next: (response) => {
          if (response?.success) {
            if (response.body) {
              this.enquiries.set(response.body);
              // Nothing to authenticate (no enquiry found a record, so the list and the "none of these" box are
              // hidden): enable the DV Submit CKYC button.
              const anyRecord = response.body.some(
                (enquiry: ICkycEnquiryListResponseBody) => (enquiry.results?.length ?? 0) > 0,
              );
              if (!anyRecord) {
                this.ckycSharedStateService.setIsDvCkycSubmitEnabled(true);
                if (this.ckycSharedStateService.searchAttemptedPhase() === SearchAttemptedPhase.DIGITAL_VERIFICATION) {
                  this.submitCkyc().subscribe((res) => {
                    if (res) {
                      this.isDefaultSubmitTriggerSuccessful.set(true);
                    }
                  });
                }
              }
            }
          } else {
            this.historyError.set(ckycErrorMessage(response, CKYC_ERROR_MESSAGES.HISTORY_LOAD_FAILED));
          }
        },
        error: (error) => {
          this.historyError.set(ckycErrorMessage(error, CKYC_ERROR_MESSAGES.HISTORY_LOAD_FAILED));
        },
      });
  }

  // Runs one CKYC search. On success it always moves to the enquiry list step and reloads the list (the new search
  // appears there). On no record it also shows "no record found" and enables manual verification.
  enquire(request: CkycSearchRequest): void {
    this.enquiryLoading.set(true);
    this.enquiryError.set(null);
    this.ckycApi
      .enquireCkyc(request as ServiceSearchRequest)
      .pipe(
        finalize(() => this.enquiryLoading.set(false)),
        takeUntil(this.reset$),
      )
      .subscribe({
        next: (response: ICkycSearchResponse) => {
          if (response.success) {
            // No record for this search: say so and allow manual verification
            // (the list shows only enquiries with records).
            if (!response.body?.results?.length) {
              this.ckycSharedStateService.setManualVerificationEnabled(true);
              this.enquiryError.set(CKYC_ERROR_MESSAGES.NO_RECORD_FOUND);
            }
            this.stepManager.goTo('enquiryReceived');
            this.loadEnquiries();
          } else {
            this.enquiryError.set(ckycErrorMessage(response, CKYC_ERROR_MESSAGES.SEARCH_FAILED));
          }
        },
        error: (error) => {
          this.enquiryError.set(ckycErrorMessage(error, CKYC_ERROR_MESSAGES.SEARCH_FAILED));
        },
      });
  }

  // SOURCE GAP: screenshot 4 does not show the entire comment near lines 178-183.
  // The mobile dialog / mode-selection explanation is partially clipped.

  // Builds a unique key for one record of one enquiry: "searchKey:enquiryId:ckycRefNo:index".
  // Not called anywhere in this repo (the match card builds its own key, see CkycEnquiryDetailsComponent.matchKey).
  matchId(enquiry: ICkycEnquiryListResponseBody, matchIndex: number): string {
    const match = enquiry.results[matchIndex];
    return [enquiry.searchKey ?? '', match?.enquiryId ?? '', match?.ckycRefNo ?? '', matchIndex].join(':');
  }

  // Sort key for displayedEnquiries: enquiryTimestamp, else lastUpdatedDate, as milliseconds; null when missing or
  // not a valid date (Date.parse returns NaN).
  private getTimestamp(enquiry: ICkycEnquiryListResponseBody): number | null {
    const timestamp = enquiry.enquiryTimestamp || enquiry.lastUpdatedDate;
    if (!timestamp) return null;
    const parsedTimestamp = Date.parse(timestamp);
    return Number.isNaN(parsedTimestamp) ? null : parsedTimestamp;
  }

  // Asks the search form to run an action (see clearForm$).
  triggerSearchAction(action: CkycSearchAction) {
    this.clearFormSubject.next(action);
  }
  // Moves the flow to another screen.
  goToStep(stepName: CkycFlowStep): void {
    this.stepManager.goTo(stepName);
  }
  /**
   * Sets the currently selected enquiry transaction body and specific search result match
   */
  setActiveMatch(enquiry: ICkycEnquiryListResponseBody, matchIndex: number): void {
    const selectedResult = enquiry.results?.[matchIndex];
    if (!selectedResult) {
      return;
    }
    const selection: IActiveMatchSelection = {
      matchIndex,
      enquiryId: selectedResult.enquiryId,
      parentEnquiry: enquiry,
      selectedResult,
      attemptId: enquiry.attemptId ?? null,
      enquiryResponseId: selectedResult.enquiryResponseId ?? null,
      ckycRefNo: selectedResult.ckycRefNo ?? null,
    };
    this.activeMatchSelection.set(selection);
  }
  // Called by CkycAuthStateService after a successful validate; pushes the details to validatedDetails$ listeners.
  emitValidatedDetails(details: ICustomerBasicDetails): void {
    this.validatedDetailsSubject.next(details);
  }
  // Back from the auth screens: also drop the match, so a later "Submit CKYC" never sends an abandoned match.
  returnToEnquiryReceived(): void {
    this.activeMatchSelection.set(null);
    this.stepManager.goTo('enquiryReceived');
  }

  /**
   * Back to the start: stops running requests and clears every signal, including the search form values.
   * Before 9689250e this service lived and died with the onboarding screen; it is app-wide now, so the screen
   * that owns the flow (DV flow, or onboarding in Profile Creation) calls this when it closes.
   * SOURCE GAP: the real file also has triggerEnquiriesResponse; reset it here too.
   */
  reset(): void {
    this.reset$.next();
    this.stepManager.goTo('search');
    this.selectedSearchOption.set(CkycSearchOption.CKYC);
    this.enquiries.set([]);
    this.activeMatchSelection.set(null);
    this.isTriggerEnquiriesSuccess.set(false);
    // App-wide service: left true, the next lead's DV screen would emit finalSubmitted as soon as it opens.
    this.isDefaultSubmitTriggerSuccessful.set(false);
    this.historyLoading.set(false);
    this.historyError.set(null);
    this.enquiryLoading.set(false);
    this.enquiryError.set(null);
    this.submitError.set(null);
    this.savedOvds.set([]);
    this.searchValues.set({});
    this.relatedPersonValues.set({});
    this.searchFileNames.set({});
  }
}
