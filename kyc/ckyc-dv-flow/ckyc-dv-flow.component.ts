// Rebuilt from commit 9689250e (diff photographs, 2026-11-03) over screenshot 147112.
// SOURCE GAP: lines the diff did not show are marked below; take this file from that branch, not from here.
// ngOnChanges and resolveCkycTrigger synced with the real file (photo 2026-11-04 17:27).
// isEditable, auto-submit emit and effect body from the other developer's diff (photos 2026-11-06).
import {
  Component,
  DestroyRef,
  OnChanges,
  OnInit,
  SimpleChanges,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { finalize } from 'rxjs';
import { ProviderFetchStatus } from 'src/app/models/account.model';
import type { ICustomerBasicDetailsFetch } from 'src/app/nri/profile-creation/ckyc-flow/ckyc-flow.model';
import type { ICustomerBasicDetails } from 'src/app/nri/profile-creation/model/customer-basic-details.model';
import { ILeadDetails } from 'src/app/nri/workflow/models/lead.model';
import { CKYC_SUBMIT_HINTS, SearchAttemptedPhase } from '../constants/ckyc-onboarding.constants';
import { CkycConsentOverviewComponent } from '../ckyc-consent-overview/ckyc-consent-overview.component';
import { CkycOnboardingComponent } from '../ckyc-onboarding.component';
import { CkycValidatedCardComponent } from './ckyc-validated-card/ckyc-validated-card.component';
import { CkycErrorAlertComponent } from '../ckyc-error-alert/ckyc-error-alert.component';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { infoIcon, sendIcon } from 'src/app/constants/icons.constants';
import { CkycAuthStateService } from '../services/ckyc-auth-state.service';
import { CkycFlowStateService } from '../services/ckyc-flow-state.service';
import { CkycSharedStateService } from '../services/ckyc-shared-state.service';
import { faL } from '@fortawesome/free-solid-svg-icons';
import { ICkycEnquiryListResponseBody } from '../models/ckyc-search-response.model';

@Component({
  selector: 'app-ckyc-dv-flow',
  // INFERRED: MatButtonModule for the new "Submit CKYC" button; the real imports array was not photographed.
  imports: [
    CkycConsentOverviewComponent,
    CkycOnboardingComponent,
    CkycValidatedCardComponent,
    CkycErrorAlertComponent,
    FontAwesomeModule,
    MatButtonModule,
  ],
  templateUrl: './ckyc-dv-flow.component.html',
  styleUrl: './ckyc-dv-flow.component.scss',
})
// CkycDvFlowComponent: the CKYC section of the DV (Digital Verification) screen. It owns the CKYC flow in DV:
// - decides from the lead whether CKYC is shown at all (resolveCkycTrigger);
// - hosts CkycOnboardingComponent, then swaps it for the validated card once a record is authenticated;
// - owns the Submit CKYC button and its checkboxes, and tells the parent with finalSubmitted when CKYC is done;
// - resets all CKYC services when it closes or is refreshed.
export class CkycDvFlowComponent implements OnChanges {
  readonly infoIcon = infoIcon;
  readonly sendIcon = sendIcon;
  leadDetails = input<ILeadDetails>();
  searchAttemptedPhase = input<SearchAttemptedPhase>();
  isEditable = input<boolean>();
  finalSubmitted = output<boolean>();
  isShowCkycFlow = signal<boolean>(false);
  readonly flowState = inject(CkycFlowStateService);
  // Plain field (not a signal): set from isTriggerEnquiriesSuccess inside the effect below.
  isShowEnquiries = false;
  readonly sharedService = inject(CkycSharedStateService);
  private readonly destroyRef = inject(DestroyRef);
  readonly authService = inject(CkycAuthStateService);

  // Set when validate consent succeeds; the template then swaps the onboarding widget for the card.
  readonly validatedDetails = signal<ICustomerBasicDetails | null>(null);
  // Checkbox under the validated card. Kept apart from sharedService.isCkycConsentChecked on purpose: that flag
  // means "none of these records pertains to the customer" and makes Submit mark every enquiry as not belonging.
  readonly isValidatedDetailsConfirmed = signal(false);

  // Why Submit CKYC is disabled. Checked in flow order: until the enquiries have run there is nothing to
  // authenticate (this used to say "Authenticate a matching record to submit." even then, e.g. after a failed
  // Trigger Enquiries).
  // The first matching rule wins, so the hint always describes the earliest missing step.
  readonly submitHint = computed(() => {
    if (!this.flowState.isTriggerEnquiriesSuccess()) return CKYC_SUBMIT_HINTS.ENQUIRIES_NOT_RUN;
    if (this.flowState.historyLoading()) return CKYC_SUBMIT_HINTS.ENQUIRIES_LOADING;
    if (this.validatedDetails()) return CKYC_SUBMIT_HINTS.CONFIRM_VALIDATED;
    if (this.flowState.displayedEnquiries().length > 0 && !this.flowState.isAtleastOneOVDRecordPresent()) {
      return CKYC_SUBMIT_HINTS.AUTHENTICATE_OR_CONFIRM_NONE;
    }
    return CKYC_SUBMIT_HINTS.AUTHENTICATE;
  });
  // Update-enquiry / submit running: Submit CKYC is disabled, so a second click cannot send it twice.
  readonly isSubmitting = signal(false);

  constructor() {
    // Watches two flow-service flags:
    // - isTriggerEnquiriesSuccess -> show the enquiries part;
    // - isDefaultSubmitTriggerSuccessful -> CKYC was submitted automatically (no records found, see loadEnquiries),
    //   so tell the parent the step is finished.
    effect(() => {
      if (this.flowState.isTriggerEnquiriesSuccess()) {
        // INFERRED: real line 50 (untracked) is hidden in the diff photo; lines 51-53 are visible.
        untracked(() => {
          this.isShowEnquiries = this.flowState.isTriggerEnquiriesSuccess();
        });
      }
      if (this.flowState.isDefaultSubmitTriggerSuccessful()) {
        untracked(() => {
          this.finalSubmitted.emit(true);
        });
      }
    });
    // This screen owns the CKYC flow in DV. The services are app-wide, so their state does not die with the
    // screen: reset all of it (and stop running calls) so the next lead starts clean.
    this.destroyRef.onDestroy(() => {
      this.authService.resetAuth();
      this.flowState.reset();
      this.sharedService.reset();
      this.flowState.isEditable.set(false);
    });
  }

  // Called by Angular whenever an input changes. New lead -> decide again if CKYC applies. isEditable -> copy it to
  // the flow service so child screens can read it.
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['leadDetails'] && changes['leadDetails'].currentValue) {
      this.resolveCkycTrigger();
    }
    if (changes['isEditable'] && changes['isEditable'].currentValue) {
      this.flowState.isEditable.set(this.isEditable()!);
    }
  }

  // Stores the lead in the shared state and shows the CKYC section only when CKYC 2 was not attempted yet and the
  // customer has no CKYC number already; otherwise the section stays hidden.
  resolveCkycTrigger() {
    if (this.leadDetails()) {
      this.sharedService.setLeadId(this.leadDetails()!.leadId);
      this.sharedService.setLeadDetails(this.leadDetails()!);
      //only enable ckyc flow in dv if isCkyc2Attempted is false and isCkycNumberAvailable is false
      if (
        !this.leadDetails()!.customerProfile.ckycDetails?.isCkyc2Attempted &&
        !this.leadDetails()!.customerProfile.ckycDetails?.isCKycNumberAvailable
      ) {
        //show ckyc section in DV screen
        this.isShowCkycFlow.set(true);
        // trigger logic
        // update lead
      } else {
        this.isShowCkycFlow.set(false);
      }
    }
  }

  // Output handler of CkycOnboardingComponent. SUCCESS with data -> keep the details (template shows the validated
  // card) and reset the checkboxes so the user must confirm before submitting. FAILURE is ignored here.
  onCustomerBasicDetailsFetch(event: ICustomerBasicDetailsFetch): void {
    if (event.status === ProviderFetchStatus.SUCCESS && event.profileData) {
      this.validatedDetails.set(event.profileData);
      // A record was authenticated, so "none of these records pertains to the customer" no longer holds.
      this.sharedService.setIsCkycConsentChecked(false);
      // Submit CKYC waits for the confirmation checkbox under the validated card.
      this.isValidatedDetailsConfirmed.set(false);
      this.sharedService.setIsDvCkycSubmitEnabled(false);
    }
  }

  // "I confirm the validated CKYC details belong to the customer" checkbox: Submit follows the box.
  setValidatedDetailsConfirmed(checked: boolean) {
    this.isValidatedDetailsConfirmed.set(checked);
    this.sharedService.setIsDvCkycSubmitEnabled(checked);
  }

  // "None of these records pertains to the customer" checkbox: Submit and the confirmation follow the box.
  setNoMatchConfirmed(checked: boolean) {
    this.sharedService.setIsCkycConsentChecked(checked);
    this.sharedService.setIsDvCkycSubmitEnabled(checked);
  }

  // Submit CKYC button. isSubmitting blocks double clicks; ckycDvSubmit() decides between update-enquiry + submit or
  // submit only. On success the parent is told via finalSubmitted. Errors are shown from flowState.submitError.
  onSubmit() {
    if (this.isSubmitting()) return;
    this.isSubmitting.set(true);
    this.flowState
      .ckycDvSubmit()
      .pipe(
        finalize(() => this.isSubmitting.set(false)),
        // Leaving the screen mid-submit: no emit on a destroyed output.
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (res) {
          this.finalSubmitted.emit(true);
        }
      });
  }

  // Bumped by refresh(). The template is keyed on it, so the whole CKYC section is created again.
  readonly refreshKey = signal(0);

  /**
   * Starts the CKYC section over, as on a fresh visit to the screen: running calls stop, the CKYC services are
   * cleared, and every child screen is created again (so whatever it loads on start is loaded again).
   * Called by the DV screen when approving returns isCkycSectionToBeRefreshed.
   */
  refresh(): void {
    // The same clean-up as when the screen closes (see the constructor)...
    this.authService.resetAuth();
    this.flowState.reset();
    this.sharedService.reset();
    // ...this component's own state...
    this.validatedDetails.set(null);
    this.isValidatedDetailsConfirmed.set(false);
    this.isSubmitting.set(false);
    this.isShowEnquiries = false;
    // ...the lead id and details that sharedService.reset() cleared (set again from the input)...
    this.resolveCkycTrigger();
    // ...and a new key, so the template rebuilds the section.
    this.refreshKey.update((key) => key + 1);
  }
  // Empty placeholder; not called anywhere in this repo.
  resolveEmptyEnquiryList() {}
}
